import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hoursFromNow, rub } from '../common/money';
import { logEvent } from '../common/order-events';
import type { AppConfig } from '../config/app.config';
import { AssignmentsService } from '../assignments/assignments.service';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { WorkflowService } from '../workflow/workflow.service';
import { termsFromSolution } from './order-terms';

@Injectable()
export class OrdersService {
    private readonly b: AppConfig['business'];
    private readonly t: AppConfig['timers'];

    constructor(
        private prisma: PrismaService,
        private queue: QueueService,
        private mail: MailService,
        private payments: PaymentsService,
        private workflow: WorkflowService,
        private assignments: AssignmentsService,
        config: ConfigService,
    ) {
        this.b = config.getOrThrow<AppConfig['business']>('business');
        this.t = config.getOrThrow<AppConfig['timers']>('timers');
    }

    // Просмотр

    async list(userId: string) {
        const business = await this.business(userId);
        return this.prisma.order.findMany({
            where: { businessId: business.id },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                status: true,
                title: true,
                price: true,
                deadlineAt: true,
                createdAt: true,
                paymentDueAt: true,
                latePenaltyPercent: true,
            },
        });
    }

    async get(userId: string, orderId: string) {
        const business = await this.business(userId);
        const order = await this.prisma.order.findFirst({
            where: { id: orderId, businessId: business.id },
            omit: {
                specialistAmount: true,
                commissionRate: true,
                adminNote: true,
            },
            include: {
                events: {
                    orderBy: { createdAt: 'asc' },
                    select: { type: true, message: true, createdAt: true },
                },
                deliveries: {
                    orderBy: { createdAt: 'desc' },
                    omit: { storageKey: true, aiNotes: true, scanResult: true },
                },
                specialist: {
                    select: { displayName: true, coefficient: true },
                },
                review: {
                    select: {
                        id: true,
                        rating: true,
                        comment: true,
                        approved: true,
                        createdAt: true,
                        allowContact: true,
                        contactPhone: true,
                    },
                },
                brief: {
                    select: {
                        solutions: {
                            select: {
                                id: true,
                                title: true,
                                price: true,
                                deadlineDays: true,
                            },
                        },
                    },
                },
            },
        });
        if (!order) throw new NotFoundException('Заказ не найден');

        // Компенсация за просрочку: удержанный с исполнителя процент идёт бизнесу
        const raw = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            select: { specialistAmount: true },
        });
        const lateCompensation =
            raw.specialistAmount && order.latePenaltyPercent > 0
                ? rub(
                      raw.specialistAmount
                          .mul(order.latePenaltyPercent)
                          .div(100),
                  )
                : null;
        const compensation = await this.prisma.transaction.aggregate({
            where: { orderId, type: 'COMPENSATION' },
            _sum: { amount: true },
        });
        return {
            ...order,
            lateCompensation,
            compensationPaid: compensation._sum.amount,
        };
    }

    // Действия бизнеса

    /** Выбор варианта решения: фиксируем условия и запускаем подбор исполнителя */
    async chooseSolution(userId: string, orderId: string, solutionId: string) {
        const order = await this.owned(userId, orderId);
        if (order.status !== 'SOLUTIONS_PENDING') {
            throw new BadRequestException(
                'Решение для этого заказа уже выбрано',
            );
        }
        const solution = await this.prisma.solution.findFirst({
            where: { id: solutionId, briefId: order.briefId },
        });
        if (!solution) throw new NotFoundException('Вариант решения не найден');

        const surcharge = order.needTraining ? this.b.trainingSurcharge : 0;
        const terms = termsFromSolution(
            solution,
            order.commissionRate,
            surcharge,
        );

        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: {
                    solutionId: solution.id,
                    status: 'SEARCHING',
                    title: solution.title,
                    technicalSpec: solution.technicalSpec,
                    difficulty: solution.difficulty,
                    rangeFrom: solution.rangeFrom,
                    rangeTo: solution.rangeTo,
                    subFrom: solution.subFrom,
                    subTo: solution.subTo,
                    skillSlugs: solution.skillSlugs,
                    price: terms.price,
                    specialistAmount: terms.specialistAmount,
                    deadlineDays: terms.deadlineDays,
                    trainingSurcharge: surcharge,
                },
            });
            await logEvent(
                tx,
                orderId,
                'SOLUTION_CHOSEN',
                `Выбрано решение «${solution.title}», ищем исполнителя`,
            );
        });
        await this.queue.match(orderId);
        return this.get(userId, orderId);
    }

    /** Эмуляция оплаты: деньги уходят в эскроу, исполнитель стартует */
    async pay(userId: string, orderId: string) {
        const order = await this.owned(userId, orderId);
        if (
            !['AWAITING_PAYMENT', 'PAYMENT_OVERDUE'].includes(order.status) ||
            !order.specialistId
        ) {
            throw new BadRequestException(
                'Этот заказ сейчас не ожидает оплаты',
            );
        }
        await this.payments.deposit(orderId);
        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: { paidAt: new Date() },
            });
            await logEvent(
                tx,
                orderId,
                'PAID',
                'Заказ оплачен, деньги удерживаются до приёмки работы',
            );
        });
        await this.queue.cancel({ kind: 'payment-due', orderId });
        await this.queue.cancel({ kind: 'payment-grace', orderId });
        await this.workflow.startWork(orderId);
        return this.get(userId, orderId);
    }

    /** Подтверждение новых условий после решения модератора */
    async confirmTerms(userId: string, orderId: string, accept: boolean) {
        const order = await this.owned(userId, orderId);
        if (order.status !== 'AWAITING_BUSINESS_CONFIRM') {
            throw new BadRequestException(
                'Подтверждать нечего: заказ не ожидает вашего ответа',
            );
        }
        await this.queue.cancel({ kind: 'confirm-expire', orderId });

        if (!accept) {
            await this.rejectTerms(orderId);
            return { ok: true };
        }
        if (order.paidAt) {
            await this.prisma.$transaction((tx) =>
                logEvent(
                    tx,
                    orderId,
                    'TERMS_CONFIRMED',
                    'Бизнес подтвердил новые условия',
                ),
            );
            await this.workflow.startWork(orderId);
            return { ok: true };
        }

        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'AWAITING_PAYMENT',
                    paymentDueAt: hoursFromNow(this.t.paymentHours),
                    confirmUntil: null,
                },
            });
            await logEvent(
                tx,
                orderId,
                'TERMS_CONFIRMED',
                'Бизнес подтвердил новые условия, ожидаем оплату',
            );
        });
        await this.queue.schedule(
            { kind: 'payment-due', orderId },
            this.t.paymentHours * 3_600_000,
        );
        const full = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            include: {
                business: { include: { user: { select: { email: true } } } },
            },
        });
        await this.mail.notify(
            full.business.user.email,
            mails.paymentNeeded(
                full.title ?? 'Заказ',
                full.price?.toString() ?? '0',
            ),
        );
        return { ok: true };
    }

    /** Вернуть закрытый за неоплату заказ в работу: ищем исполнителя заново */
    async reactivate(userId: string, orderId: string) {
        const order = await this.owned(userId, orderId);
        if (order.status !== 'PAUSED')
            throw new BadRequestException('Заказ не приостановлен');
        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'SEARCHING',
                    searchAttempts: 0,
                    paymentDueAt: null,
                    paymentGraceUntil: null,
                },
            });
            await logEvent(
                tx,
                orderId,
                'REACTIVATED',
                'Заказ активирован заново, ищем исполнителя',
            );
        });
        await this.queue.match(orderId);
        return this.get(userId, orderId);
    }

    // Таймеры

    /** 12 часов на оплату прошли: даём ещё 12 */
    async onPaymentDue(orderId: string) {
        const order = await this.prisma.order.findUnique({
            where: { id: orderId },
            include: {
                business: { include: { user: { select: { email: true } } } },
            },
        });
        if (!order || order.status !== 'AWAITING_PAYMENT') return;
        const graceUntil = hoursFromNow(this.t.paymentGraceHours);
        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'PAYMENT_OVERDUE',
                    paymentGraceUntil: graceUntil,
                },
            });
            await logEvent(
                tx,
                orderId,
                'PAYMENT_OVERDUE',
                'Срок оплаты истёк, даём дополнительное время',
            );
        });
        await this.queue.schedule(
            { kind: 'payment-grace', orderId },
            this.t.paymentGraceHours * 3_600_000,
        );
        await this.mail.notify(
            order.business.user.email,
            mails.paymentOverdue(order.title ?? 'Заказ'),
        );
    }

    /** Дополнительное время вышло: заказ закрывается, исполнитель освобождается без санкций */
    async onPaymentGrace(orderId: string) {
        const order = await this.prisma.order.findUnique({
            where: { id: orderId },
            include: {
                business: { include: { user: { select: { email: true } } } },
                specialist: { include: { user: { select: { email: true } } } },
            },
        });
        if (!order || order.status !== 'PAYMENT_OVERDUE') return;
        await this.prisma.$transaction(async (tx) => {
            await tx.assignment.updateMany({
                where: { orderId, status: 'ACCEPTED' },
                data: { status: 'CANCELLED' },
            });
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'PAUSED',
                    specialistId: null,
                    paymentDueAt: null,
                    paymentGraceUntil: null,
                },
            });
            await logEvent(
                tx,
                orderId,
                'PAUSED',
                'Заказ закрыт из-за отсутствия оплаты, исполнитель освобождён',
            );
        });
        const title = order.title ?? 'Заказ';
        await this.mail.notify(
            order.business.user.email,
            mails.orderPaused(title),
        );
        if (order.specialist)
            await this.mail.notify(
                order.specialist.user.email,
                mails.orderReleased(title),
            );
    }

    /** Бизнес не ответил на новые условия за отведённое время — считаем отказом */
    async onConfirmExpire(orderId: string) {
        const order = await this.prisma.order.findUnique({
            where: { id: orderId },
            select: { status: true },
        });
        if (order?.status !== 'AWAITING_BUSINESS_CONFIRM') return;
        await this.rejectTerms(orderId);
    }

    // helpers

    /** Бизнес отказался от изменённых условий: возвращаем исходные и ищем другого исполнителя */
    private async rejectTerms(orderId: string) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
                brief: { select: { solutions: true } },
            },
        });
        const solution = order.brief.solutions.find(
            (s) => s.id === order.solutionId,
        );
        const original = solution
            ? termsFromSolution(
                  solution,
                  order.commissionRate,
                  Number(order.trainingSurcharge),
              )
            : null;

        await this.prisma.$transaction(async (tx) => {
            await tx.assignment.updateMany({
                where: { orderId, status: 'ACCEPTED' },
                data: { status: 'REPLACED' },
            });
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'SEARCHING',
                    specialistId: null,
                    confirmUntil: null,
                    ...(original ?? {}),
                },
            });
            await logEvent(
                tx,
                orderId,
                'TERMS_DECLINED',
                'Новые условия не подтверждены, ищем другого исполнителя',
            );
        });
        if (order.specialist) {
            await this.mail.notify(
                order.specialist.user.email,
                mails.termsDeclinedSpecialist(order.title ?? 'Заказ'),
            );
        }
        await this.assignments.offerNext(orderId);
    }

    private business(userId: string) {
        return this.prisma.businessProfile.findUniqueOrThrow({
            where: { userId },
        });
    }

    private async owned(userId: string, orderId: string) {
        const business = await this.business(userId);
        const order = await this.prisma.order.findFirst({
            where: { id: orderId, businessId: business.id },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        return order;
    }
}

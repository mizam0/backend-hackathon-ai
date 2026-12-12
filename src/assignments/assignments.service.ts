import {
    BadRequestException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AssignmentStatus } from '@prisma/client';
import { hoursFromNow, rub } from '../common/money';
import { logEvent } from '../common/order-events';
import type { AppConfig } from '../config/app.config';
import { DisciplineService } from '../discipline/discipline.service';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import {
    BUSY_ORDER_STATUSES,
    MatchingService,
} from '../matching/matching.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { WorkflowService } from '../workflow/workflow.service';
import { DeclineDto, DisputeDto, ResolveDisputeDto } from './assignments.dto';

@Injectable()
export class AssignmentsService {
    private readonly t: AppConfig['timers'];
    private readonly d: AppConfig['discipline'];

    constructor(
        private prisma: PrismaService,
        private matching: MatchingService,
        private discipline: DisciplineService,
        private queue: QueueService,
        private mail: MailService,
        private workflow: WorkflowService,
        private payments: PaymentsService,
        config: ConfigService,
    ) {
        this.t = config.getOrThrow<AppConfig['timers']>('timers');
        this.d = config.getOrThrow<AppConfig['discipline']>('discipline');
    }

    // Подбор и предложение

    /** Найти следующего исполнителя и предложить ему заказ */
    async offerNext(orderId: string) {
        const order = await this.prisma.order.findUnique({
            where: { id: orderId },
            include: {
                assignments: { select: { specialistId: true, status: true } },
            },
        });
        if (
            !order ||
            !['SEARCHING', 'AWAITING_SPECIALIST'].includes(order.status)
        )
            return;
        if (
            order.assignments.some(
                (a) => a.status === 'OFFERED' || a.status === 'DISPUTING',
            )
        )
            return;

        if (order.searchAttempts >= this.d.maxSearchAttempts) {
            return this.escalate(
                orderId,
                'Исполнитель не найден за допустимое число попыток',
            );
        }

        const picked = await this.matching.pick(
            {
                orderId,
                title: order.title,
                technicalSpec: order.technicalSpec,
                difficulty: order.difficulty,
                skillSlugs: order.skillSlugs,
            },
            order.assignments
                .filter((a) => a.status !== 'CANCELLED')
                .map((a) => a.specialistId),
        );

        if (!picked) {
            const attempts = order.searchAttempts + 1;
            await this.prisma.$transaction(async (tx) => {
                await tx.order.update({
                    where: { id: orderId },
                    data: { status: 'SEARCHING', searchAttempts: attempts },
                });
                await logEvent(
                    tx,
                    orderId,
                    'NO_CANDIDATES',
                    'Подходящих исполнителей пока нет, повторим поиск позже',
                );
            });
            if (attempts >= this.d.maxSearchAttempts) {
                return this.escalate(orderId, 'Подходящих исполнителей нет');
            }
            await this.queue.match(
                orderId,
                this.t.noCandidateRetryMinutes * 60_000,
            );
            return;
        }

        await this.offerTo(
            orderId,
            picked.candidate.specialistId,
            picked.candidate.score,
            picked.reason,
        );
    }

    /** Предложить заказ конкретному исполнителю (используется подбором и админом) */
    async offerTo(
        orderId: string,
        specialistId: string,
        score?: number,
        reason?: string,
    ) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
        });
        if (order.specialistAmount === null || order.deadlineDays === null) {
            throw new BadRequestException('У заказа не заданы цена и срок');
        }
        const specialist =
            await this.prisma.specialistProfile.findUniqueOrThrow({
                where: { id: specialistId },
                include: { user: { select: { email: true } } },
            });

        const assignment = await this.prisma.$transaction(async (tx) => {
            const created = await tx.assignment.create({
                data: {
                    orderId,
                    specialistId,
                    price: order.specialistAmount!,
                    deadlineDays: order.deadlineDays!,
                    score,
                    aiReason: reason,
                    expiresAt: hoursFromNow(this.t.specialistResponseHours),
                    disputeUntil: hoursFromNow(this.t.disputeWindowHours),
                },
            });
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'AWAITING_SPECIALIST',
                    searchAttempts: { increment: 1 },
                },
            });
            await logEvent(
                tx,
                orderId,
                'OFFERED',
                'Заказ предложен исполнителю',
            );
            return created;
        });

        await this.queue.schedule(
            { kind: 'assignment-expire', assignmentId: assignment.id },
            this.t.specialistResponseHours * 3_600_000,
        );
        await this.queue.schedule(
            { kind: 'assignment-remind', assignmentId: assignment.id },
            this.t.offerRemindHours * 3_600_000,
        );
        await this.mail.notify(
            specialist.user.email,
            mails.newOffer(
                order.title ?? 'Заказ',
                order.specialistAmount.toString(),
                order.deadlineDays,
            ),
        );
        return assignment;
    }

    private async escalate(orderId: string, why: string) {
        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: { status: 'NEEDS_ADMIN', escalatedAt: new Date() },
            });
            await logEvent(
                tx,
                orderId,
                'NEEDS_ADMIN',
                `${why}. Заказ передан администратору`,
            );
        });
    }

    /**
     * Снять оплаченный заказ с исполнителя и искать нового.
     * Бизнесу начисляется компенсация из комиссии платформы, деньги в эскроу остаются.
     */
    async reassign(
        orderId: string,
        compensation: number | string,
        note: string,
    ) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            include: {
                business: { include: { user: { select: { email: true } } } },
                specialist: { include: { user: { select: { email: true } } } },
            },
        });
        await this.workflow.clearOrderTimers(orderId);

        const paid = await this.prisma.$transaction(async (tx) => {
            await tx.assignment.updateMany({
                where: { orderId, status: 'ACCEPTED' },
                data: { status: 'REPLACED' },
            });
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'SEARCHING',
                    specialistId: null,
                    searchAttempts: 0,
                    aiFailCount: 0,
                    businessRejectCount: 0,
                    startedAt: null,
                    deadlineAt: null,
                    deliveredAt: null,
                    latePenaltyPercent: 0,
                    escalatedAt: null,
                },
            });
            const value = await this.payments.compensate(
                tx,
                orderId,
                compensation,
                note,
            );
            await logEvent(
                tx,
                orderId,
                'REASSIGNED',
                `${note}. Ищем нового исполнителя`,
            );
            return value;
        });

        const title = order.title ?? 'Заказ';
        await this.mail.notify(
            order.business.user.email,
            mails.orderReassigned(title, paid.toString()),
        );
        if (order.specialist) {
            await this.mail.notify(
                order.specialist.user.email,
                mails.orderRemoved(title),
            );
        }
        await this.queue.match(orderId);
    }

    /** Закрыть активные предложения заказа (отмена, переназначение) */
    async closeActive(
        orderId: string,
        status: Extract<AssignmentStatus, 'CANCELLED' | 'REPLACED' | 'EXPIRED'>,
    ) {
        const active = await this.prisma.assignment.findMany({
            where: { orderId, status: { in: ['OFFERED', 'DISPUTING'] } },
            select: { id: true },
        });
        if (!active.length) return;
        await this.prisma.assignment.updateMany({
            where: { id: { in: active.map((a) => a.id) } },
            data: { status },
        });
        for (const a of active) await this.clearTimers(a.id);
    }

    private async clearTimers(assignmentId: string) {
        await this.queue.cancel({ kind: 'assignment-expire', assignmentId });
        await this.queue.cancel({ kind: 'assignment-remind', assignmentId });
    }

    // ───────────── Действия исполнителя ─────────────

    async listMine(userId: string) {
        const profile = await this.profile(userId);
        return this.prisma.assignment.findMany({
            where: { specialistId: profile.id },
            orderBy: { createdAt: 'desc' },
            select: this.view,
        });
    }

    async getMine(userId: string, id: string) {
        const profile = await this.profile(userId);
        const a = await this.prisma.assignment.findFirst({
            where: { id, specialistId: profile.id },
            select: this.view,
        });
        if (!a) throw new NotFoundException('Предложение не найдено');
        return a;
    }

    async accept(userId: string, id: string) {
        const profile = await this.profile(userId);
        const a = await this.owned(profile.id, id);
        const now = new Date();

        if (a.status !== 'OFFERED')
            throw new BadRequestException(
                'Этот заказ уже недоступен для принятия',
            );
        if (a.expiresAt <= now)
            throw new BadRequestException('Время на ответ истекло');
        if (profile.isBanned)
            throw new ForbiddenException(
                'Аккаунт заблокирован, подайте апелляцию',
            );
        if (profile.verificationStatus !== 'APPROVED') {
            throw new ForbiddenException('Сначала пройдите верификацию');
        }
        const busy = await this.prisma.order.count({
            where: {
                specialistId: profile.id,
                id: { not: a.orderId },
                status: { in: BUSY_ORDER_STATUSES },
            },
        });
        if (busy)
            throw new BadRequestException(
                'У вас уже есть заказ в работе. Завершите его, чтобы взять новый',
            );

        const claimed = await this.prisma.assignment.updateMany({
            where: { id, status: 'OFFERED' },
            data: { status: 'ACCEPTED', respondedAt: now },
        });
        if (!claimed.count)
            throw new BadRequestException(
                'Этот заказ уже недоступен для принятия',
            );
        await this.clearTimers(id);

        const order = a.order;
        const alreadyPaid = !!order.paidAt;
        const paymentDueAt = alreadyPaid
            ? null
            : hoursFromNow(this.t.paymentHours);

        await this.prisma.$transaction(async (tx) => {
            await tx.specialistProfile.update({
                where: { id: profile.id },
                data: { lastOrderAt: now },
            });
            await tx.order.update({
                where: { id: order.id },
                data: {
                    specialistId: profile.id,
                    status: 'AWAITING_PAYMENT',
                    paymentDueAt,
                    paymentGraceUntil: null,
                },
            });
            await logEvent(
                tx,
                order.id,
                'ACCEPTED',
                'Исполнитель принял заказ',
            );
        });

        const title = order.title ?? 'Заказ';
        if (alreadyPaid) {
            await this.workflow.startWork(order.id, true);
        } else {
            await this.queue.schedule(
                { kind: 'payment-due', orderId: order.id },
                this.t.paymentHours * 3_600_000,
            );
            const email = order.business.user.email;
            await this.mail.notify(email, mails.specialistAccepted(title));
            await this.mail.notify(
                email,
                mails.paymentNeeded(title, order.price?.toString() ?? '0'),
            );
        }
        return { ok: true };
    }

    async decline(userId: string, id: string, dto: DeclineDto) {
        const profile = await this.profile(userId);
        const a = await this.owned(profile.id, id);
        if (a.status !== 'OFFERED')
            throw new BadRequestException('Этот заказ уже недоступен');

        const claimed = await this.prisma.assignment.updateMany({
            where: { id, status: 'OFFERED' },
            data: {
                status: 'DECLINED',
                declineReason: dto.reason,
                respondedAt: new Date(),
            },
        });
        if (!claimed.count)
            throw new BadRequestException('Этот заказ уже недоступен');
        await this.clearTimers(id);

        await logEvent(
            this.prisma,
            a.orderId,
            'DECLINED',
            'Исполнитель отказался от заказа',
        );
        await this.discipline.refusal(profile.id, a.orderId, dto.reason);
        await this.offerNext(a.orderId);
        return { ok: true };
    }

    /** Оспаривание цены или срока: в течение 6 часов после предложения и до принятия */
    async dispute(userId: string, id: string, dto: DisputeDto) {
        const profile = await this.profile(userId);
        const a = await this.owned(profile.id, id);
        const now = new Date();

        if (a.status !== 'OFFERED')
            throw new BadRequestException(
                'Оспорить можно только непринятый заказ',
            );
        if (a.disputeUntil <= now)
            throw new BadRequestException('Время на оспаривание истекло');
        if (a.dispute)
            throw new BadRequestException(
                'Вы уже оспаривали условия этого заказа',
            );
        if (dto.proposedPrice === undefined && dto.proposedDays === undefined) {
            throw new BadRequestException('Укажите желаемую цену или срок');
        }
        if (a.order.paidAt && dto.proposedPrice !== undefined) {
            throw new BadRequestException(
                'Заказ уже оплачен бизнесом: можно оспорить только срок',
            );
        }

        const claimed = await this.prisma.assignment.updateMany({
            where: { id, status: 'OFFERED' },
            data: { status: 'DISPUTING' },
        });
        if (!claimed.count)
            throw new BadRequestException('Заказ уже недоступен');
        await this.clearTimers(id);

        await this.prisma.$transaction(async (tx) => {
            await tx.priceDispute.create({
                data: {
                    assignmentId: id,
                    orderId: a.orderId,
                    proposedPrice: dto.proposedPrice,
                    proposedDays: dto.proposedDays,
                    reason: dto.reason,
                },
            });
            await tx.order.update({
                where: { id: a.orderId },
                data: { status: 'PRICE_REVIEW' },
            });
            await logEvent(
                tx,
                a.orderId,
                'DISPUTE',
                'Исполнитель оспорил цену или срок, решение за модератором',
            );
        });
        await this.mail.notify(
            profile.user.email,
            mails.disputeCreated(a.order.title ?? 'Заказ'),
        );
        return { ok: true };
    }

    // Решение модератора

    async resolveDispute(disputeId: string, dto: ResolveDisputeDto) {
        const dispute = await this.prisma.priceDispute.findUnique({
            where: { id: disputeId },
            include: {
                assignment: {
                    include: {
                        specialist: {
                            include: { user: { select: { email: true } } },
                        },
                    },
                },
                order: {
                    include: {
                        business: {
                            include: { user: { select: { email: true } } },
                        },
                    },
                },
            },
        });
        if (
            !dispute ||
            dispute.status !== 'PENDING' ||
            dispute.assignment.status !== 'DISPUTING'
        ) {
            throw new BadRequestException(
                'Оспаривание не найдено или уже рассмотрено',
            );
        }
        const { assignment, order } = dispute;
        const title = order.title ?? 'Заказ';
        const specialistEmail = assignment.specialist.user.email;
        const now = new Date();

        if (dto.action === 'REJECT') {
            const expiresAt = hoursFromNow(this.t.specialistResponseHours);
            await this.prisma.$transaction(async (tx) => {
                await tx.priceDispute.update({
                    where: { id: disputeId },
                    data: {
                        status: 'REJECTED',
                        moderatorNote: dto.note,
                        resolvedAt: now,
                    },
                });
                await tx.assignment.update({
                    where: { id: assignment.id },
                    data: { status: 'OFFERED', expiresAt },
                });
                await tx.order.update({
                    where: { id: order.id },
                    data: { status: 'AWAITING_SPECIALIST' },
                });
                await logEvent(
                    tx,
                    order.id,
                    'DISPUTE_REJECTED',
                    'Модератор оставил прежние условия',
                );
            });
            await this.queue.schedule(
                { kind: 'assignment-expire', assignmentId: assignment.id },
                this.t.specialistResponseHours * 3_600_000,
            );
            await this.mail.notify(
                specialistEmail,
                mails.disputeRejected(title, dto.note),
            );
            return { ok: true };
        }

        // ADJUST: цена исполнителя → цена для бизнеса (+ надбавка за обучение, она остаётся платформе)
        const finalPrice =
            dto.finalPrice ?? Number(dispute.proposedPrice ?? assignment.price);
        const finalDays =
            dto.finalDays ?? dispute.proposedDays ?? assignment.deadlineDays;
        const specialistAmount = rub(finalPrice);
        const price = rub(specialistAmount.div(1 - order.commissionRate)).plus(
            order.trainingSurcharge,
        );
        const confirmUntil = hoursFromNow(this.t.confirmTermsHours);

        await this.prisma.$transaction(async (tx) => {
            await tx.priceDispute.update({
                where: { id: disputeId },
                data: {
                    status: 'ADJUSTED',
                    finalPrice: specialistAmount,
                    finalDays,
                    moderatorNote: dto.note,
                    resolvedAt: now,
                },
            });
            await tx.assignment.update({
                where: { id: assignment.id },
                data: {
                    status: 'ACCEPTED',
                    price: specialistAmount,
                    deadlineDays: finalDays,
                    respondedAt: now,
                },
            });
            await tx.order.update({
                where: { id: order.id },
                data: {
                    specialistId: assignment.specialistId,
                    specialistAmount,
                    price,
                    deadlineDays: finalDays,
                    status: 'AWAITING_BUSINESS_CONFIRM',
                    confirmUntil,
                },
            });
            await tx.specialistProfile.update({
                where: { id: assignment.specialistId },
                data: { lastOrderAt: now },
            });
            await logEvent(
                tx,
                order.id,
                'TERMS_ADJUSTED',
                'Условия заказа изменены, ожидаем подтверждения бизнеса',
                {
                    price: price.toString(),
                    deadlineDays: finalDays,
                },
            );
        });
        await this.queue.schedule(
            { kind: 'confirm-expire', orderId: order.id },
            this.t.confirmTermsHours * 3_600_000,
        );
        await this.mail.notify(
            specialistEmail,
            mails.disputeAdjusted(
                title,
                specialistAmount.toString(),
                finalDays,
            ),
        );
        await this.mail.notify(
            order.business.user.email,
            mails.businessConfirmTerms(title, price.toString(), finalDays),
        );
        return { ok: true };
    }

    pendingDisputes() {
        return this.prisma.priceDispute.findMany({
            where: { status: 'PENDING' },
            orderBy: { createdAt: 'asc' },
            include: {
                assignment: {
                    select: {
                        price: true,
                        deadlineDays: true,
                        specialistId: true,
                    },
                },
                order: {
                    select: {
                        id: true,
                        title: true,
                        price: true,
                        technicalSpec: true,
                    },
                },
            },
        });
    }

    // Таймеры

    async onExpire(assignmentId: string) {
        const a = await this.prisma.assignment.findUnique({
            where: { id: assignmentId },
            include: { order: { select: { title: true } } },
        });
        if (!a || a.status !== 'OFFERED' || a.expiresAt > new Date()) return;

        const claimed = await this.prisma.assignment.updateMany({
            where: { id: assignmentId, status: 'OFFERED' },
            data: { status: 'SKIPPED' },
        });
        if (!claimed.count) return;
        await this.queue.cancel({ kind: 'assignment-remind', assignmentId });
        await logEvent(
            this.prisma,
            a.orderId,
            'SKIPPED',
            'Исполнитель не ответил за 24 часа, ищем другого',
        );
        await this.discipline.skip(
            a.specialistId,
            a.orderId,
            a.order.title ?? 'Заказ',
        );
        await this.offerNext(a.orderId);
    }

    async onRemind(assignmentId: string) {
        const a = await this.prisma.assignment.findUnique({
            where: { id: assignmentId },
            include: {
                order: { select: { title: true } },
                specialist: { include: { user: { select: { email: true } } } },
            },
        });
        if (!a || a.status !== 'OFFERED') return;
        await this.mail.notify(
            a.specialist.user.email,
            mails.offerReminder(a.order.title ?? 'Заказ'),
        );
    }

    // helpers

    private readonly view = {
        id: true,
        status: true,
        price: true,
        deadlineDays: true,
        offeredAt: true,
        expiresAt: true,
        disputeUntil: true,
        respondedAt: true,
        declineReason: true,
        dispute: {
            select: {
                status: true,
                proposedPrice: true,
                proposedDays: true,
                reason: true,
                finalPrice: true,
                finalDays: true,
                moderatorNote: true,
            },
        },
        order: {
            select: {
                id: true,
                status: true,
                title: true,
                technicalSpec: true,
                skillSlugs: true,
                deadlineAt: true,
                latePenaltyPercent: true,
            },
        },
    } as const;

    private profile(userId: string) {
        return this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
            include: { user: { select: { email: true } } },
        });
    }

    private async owned(specialistId: string, id: string) {
        const a = await this.prisma.assignment.findFirst({
            where: { id, specialistId },
            include: {
                dispute: true,
                order: {
                    include: {
                        business: {
                            include: { user: { select: { email: true } } },
                        },
                    },
                },
            },
        });
        if (!a) throw new NotFoundException('Предложение не найдено');
        return a;
    }
}

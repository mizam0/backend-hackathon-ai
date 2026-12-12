import {
    BadRequestException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AssignmentsService } from '../assignments/assignments.service';
import { latePercent } from '../common/late';
import { logEvent } from '../common/order-events';
import type { AppConfig } from '../config/app.config';
import { CoefficientService } from '../discipline/coefficient.service';
import { DisciplineService } from '../discipline/discipline.service';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { StorageService } from '../storage/storage.service';
import { WorkflowService } from '../workflow/workflow.service';
import {
    RejectWorkDto,
    SubmitDeliveryDto,
    UploadUrlDto,
} from './deliveries.dto';

const WORKING = ['IN_PROGRESS', 'REVISION'] as const;

@Injectable()
export class DeliveriesService {
    private readonly up: AppConfig['uploads'];
    private readonly late: AppConfig['late'];
    private readonly d: AppConfig['discipline'];
    private readonly comp: AppConfig['compensation'];

    constructor(
        private prisma: PrismaService,
        private storage: StorageService,
        private queue: QueueService,
        private mail: MailService,
        private payments: PaymentsService,
        private workflow: WorkflowService,
        private assignments: AssignmentsService,
        private coefficient: CoefficientService,
        private discipline: DisciplineService,
        config: ConfigService,
    ) {
        this.up = config.getOrThrow<AppConfig['uploads']>('uploads');
        this.late = config.getOrThrow<AppConfig['late']>('late');
        this.d = config.getOrThrow<AppConfig['discipline']>('discipline');
        this.comp =
            config.getOrThrow<AppConfig['compensation']>('compensation');
    }

    // Исполнитель

    /** Шаг 1: presigned-ссылка. Фронт грузит zip напрямую в S3 методом PUT с Content-Type: application/zip */
    async uploadUrl(userId: string, dto: UploadUrlDto) {
        const profile = await this.specialist(userId);
        const order = await this.prisma.order.findFirst({
            where: { id: dto.orderId, specialistId: profile.id },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        if (!WORKING.includes(order.status as (typeof WORKING)[number])) {
            throw new BadRequestException(
                'Сейчас сдать работу по этому заказу нельзя',
            );
        }
        if (dto.sizeBytes > this.up.maxZipBytes) {
            throw new BadRequestException(
                `Архив слишком большой, максимум ${Math.floor(this.up.maxZipBytes / 1024 / 1024)} МБ`,
            );
        }

        await this.prisma.delivery.deleteMany({
            where: { orderId: order.id, status: 'UPLOADING' },
        });
        const attempt =
            (await this.prisma.delivery.count({
                where: { orderId: order.id },
            })) + 1;
        const storageKey = `deliveries/${order.id}/${randomUUID()}.zip`;
        const delivery = await this.prisma.delivery.create({
            data: {
                orderId: order.id,
                attempt,
                storageKey,
                fileName: dto.fileName,
                sizeBytes: dto.sizeBytes,
            },
        });
        const url = await this.storage.uploadUrl(
            storageKey,
            'application/zip',
            this.up.urlTtlSeconds,
        );
        return {
            deliveryId: delivery.id,
            uploadUrl: url,
            method: 'PUT',
            headers: { 'Content-Type': 'application/zip' },
            expiresInSeconds: this.up.urlTtlSeconds,
        };
    }

    /** Шаг 2: файл загружен, отправляем на проверки */
    async submit(userId: string, deliveryId: string, dto: SubmitDeliveryDto) {
        const profile = await this.specialist(userId);
        const delivery = await this.prisma.delivery.findFirst({
            where: { id: deliveryId, order: { specialistId: profile.id } },
            include: { order: true },
        });
        if (!delivery) throw new NotFoundException('Сдача не найдена');
        if (delivery.status !== 'UPLOADING')
            throw new BadRequestException('Эта сдача уже отправлена');
        if (
            !WORKING.includes(delivery.order.status as (typeof WORKING)[number])
        ) {
            throw new BadRequestException(
                'Сейчас сдать работу по этому заказу нельзя',
            );
        }

        const size = await this.storage.size(delivery.storageKey);
        if (size === null || size === 0)
            throw new BadRequestException(
                'Файл не найден в хранилище. Загрузите архив заново',
            );
        if (size > this.up.maxZipBytes) {
            await this.storage
                .remove(delivery.storageKey)
                .catch(() => undefined);
            throw new BadRequestException('Архив слишком большой');
        }

        await this.prisma.$transaction(async (tx) => {
            await tx.delivery.update({
                where: { id: deliveryId },
                data: {
                    status: 'SCANNING',
                    comment: dto.comment,
                    sizeBytes: size,
                },
            });
            await tx.order.update({
                where: { id: delivery.orderId },
                data: {
                    status: 'DELIVERY_CHECK',
                    deliveredAt: delivery.order.deliveredAt ?? new Date(),
                },
            });
            await logEvent(
                tx,
                delivery.orderId,
                'DELIVERED',
                `Работа сдана (попытка ${delivery.attempt}), идёт проверка`,
            );
        });
        for (const kind of [
            'deadline-warn',
            'deadline-passed',
            'escalate-overdue',
        ] as const) {
            await this.queue.cancel({ kind, orderId: delivery.orderId });
        }
        await this.queue.scanDelivery(deliveryId);
        await this.mail.notify(
            profile.user.email,
            mails.deliverySubmitted(delivery.order.title ?? 'Заказ'),
        );
        return { ok: true };
    }

    async listForSpecialist(userId: string, orderId: string) {
        const profile = await this.specialist(userId);
        return this.prisma.delivery.findMany({
            where: { orderId, order: { specialistId: profile.id } },
            orderBy: { createdAt: 'desc' },
            omit: { storageKey: true, scanResult: true },
        });
    }

    // Результаты автоматических проверок (вызывает DeliveryChecker)

    async markInfected(deliveryId: string, signature: string) {
        const d = await this.loadForCheck(deliveryId);
        await this.storage.remove(d.storageKey).catch(() => undefined);
        await this.prisma.$transaction(async (tx) => {
            await tx.delivery.update({
                where: { id: deliveryId },
                data: { status: 'INFECTED', scanResult: signature },
            });
            await tx.order.update({
                where: { id: d.orderId },
                data: {
                    status:
                        d.attempt > 1 &&
                        d.order.aiFailCount + d.order.businessRejectCount > 0
                            ? 'REVISION'
                            : 'IN_PROGRESS',
                },
            });
            await logEvent(
                tx,
                d.orderId,
                'INFECTED',
                'В архиве найдена угроза, файл удалён. Нужна новая загрузка',
            );
        });
        await this.workflow.rearmDeadline(d.orderId);
        await this.notifySpecialist(
            d,
            mails.deliveryInfected(d.order.title ?? 'Заказ'),
        );
    }

    async markScanClean(deliveryId: string) {
        await this.prisma.delivery.update({
            where: { id: deliveryId },
            data: { status: 'AI_CHECK', scanResult: 'clean' },
        });
    }

    async markPassed(deliveryId: string, notes: string) {
        const d = await this.loadForCheck(deliveryId);
        await this.prisma.$transaction(async (tx) => {
            await tx.delivery.update({
                where: { id: deliveryId },
                data: {
                    status: 'READY_FOR_BUSINESS',
                    aiVerdict: 'PASS',
                    aiNotes: { notes },
                },
            });
            await tx.order.update({
                where: { id: d.orderId },
                data: { status: 'AWAITING_BUSINESS_REVIEW' },
            });
            await logEvent(
                tx,
                d.orderId,
                'READY',
                'Работа прошла проверки и ждёт вашей приёмки',
            );
        });
        const business = await this.prisma.order.findUniqueOrThrow({
            where: { id: d.orderId },
            select: {
                business: { select: { user: { select: { email: true } } } },
            },
        });
        await this.mail.notify(
            business.business.user.email,
            mails.readyForBusiness(d.order.title ?? 'Заказ'),
        );
    }

    /** ИИ вернул FAIL: две доработки, на третий раз — варн и смена исполнителя */
    async markAiFailed(deliveryId: string, notes: string) {
        const d = await this.loadForCheck(deliveryId);
        const fails = d.order.aiFailCount + 1;
        const title = d.order.title ?? 'Заказ';

        await this.prisma.$transaction(async (tx) => {
            await tx.delivery.update({
                where: { id: deliveryId },
                data: {
                    status: 'AI_FAILED',
                    aiVerdict: 'FAIL',
                    aiNotes: { notes },
                },
            });
            await tx.order.update({
                where: { id: d.orderId },
                data: {
                    aiFailCount: fails,
                    status:
                        fails >= this.d.maxAiFails
                            ? d.order.status
                            : 'REVISION',
                },
            });
            await logEvent(
                tx,
                d.orderId,
                'AI_FAILED',
                `Работа не прошла проверку на соответствие ТЗ (${fails}/${this.d.maxAiFails})`,
            );
        });

        if (fails < this.d.maxAiFails) {
            await this.workflow.rearmDeadline(d.orderId);
            await this.notifySpecialist(
                d,
                mails.deliveryAiFailed(title, notes),
            );
            return;
        }

        const specialistId = d.order.specialistId;
        if (specialistId) {
            await this.discipline.warnNow(
                specialistId,
                'AI_FAIL',
                d.orderId,
                'Работа трижды не прошла проверку на соответствие ТЗ',
            );
        }
        const order = d.order;
        const commission =
            order.price && order.specialistAmount
                ? order.price
                      .minus(order.specialistAmount)
                      .minus(order.trainingSurcharge)
                : null;
        const compensation = commission
            ? commission.mul(this.comp.aiFailCommissionShare)
            : 0;
        await this.assignments.reassign(
            d.orderId,
            compensation.toString(),
            'Работа трижды не прошла проверку, бизнесу начислена компенсация',
        );
    }

    // Бизнес

    async downloadForBusiness(userId: string, deliveryId: string) {
        const business = await this.prisma.businessProfile.findUniqueOrThrow({
            where: { userId },
        });
        const delivery = await this.prisma.delivery.findFirst({
            where: {
                id: deliveryId,
                order: { businessId: business.id },
                status: { in: ['READY_FOR_BUSINESS', 'ACCEPTED', 'REJECTED'] },
            },
        });
        if (!delivery) throw new NotFoundException('Сдача не найдена');
        return {
            url: await this.storage.downloadUrl(delivery.storageKey),
            fileName: delivery.fileName,
        };
    }

    async downloadForAdmin(deliveryId: string) {
        const delivery = await this.prisma.delivery.findUnique({
            where: { id: deliveryId },
        });
        if (!delivery) throw new NotFoundException('Сдача не найдена');
        return {
            url: await this.storage.downloadUrl(delivery.storageKey),
            fileName: delivery.fileName,
        };
    }

    async accept(userId: string, orderId: string) {
        const business = await this.prisma.businessProfile.findUniqueOrThrow({
            where: { userId },
        });
        const order = await this.prisma.order.findFirst({
            where: { id: orderId, businessId: business.id },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        if (order.status !== 'AWAITING_BUSINESS_REVIEW') {
            throw new BadRequestException(
                'Сейчас у заказа нет работы на приёмку',
            );
        }
        await this.finalize(orderId);
        return { ok: true };
    }

    /** Первое отклонение идёт сразу исполнителю, последующие — через админа */
    async reject(userId: string, orderId: string, dto: RejectWorkDto) {
        const business = await this.prisma.businessProfile.findUniqueOrThrow({
            where: { userId },
        });
        const order = await this.prisma.order.findFirst({
            where: { id: orderId, businessId: business.id },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
            },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        if (order.status !== 'AWAITING_BUSINESS_REVIEW') {
            throw new BadRequestException(
                'Сейчас у заказа нет работы на приёмку',
            );
        }
        const delivery = await this.prisma.delivery.findFirst({
            where: { orderId, status: 'READY_FOR_BUSINESS' },
            orderBy: { createdAt: 'desc' },
        });
        if (!delivery) throw new BadRequestException('Нет работы на приёмку');

        const first = order.businessRejectCount === 0;
        await this.prisma.$transaction(async (tx) => {
            await tx.delivery.update({
                where: { id: delivery.id },
                data: { status: 'REJECTED', rejectReason: dto.reason },
            });
            await tx.order.update({
                where: { id: orderId },
                data: {
                    businessRejectCount: { increment: 1 },
                    status: first ? 'REVISION' : 'DISPUTED',
                },
            });
            await logEvent(
                tx,
                orderId,
                'BUSINESS_REJECTED',
                first
                    ? 'Бизнес вернул работу на доработку'
                    : 'Бизнес снова отклонил работу, решение за администратором',
                { reason: dto.reason },
            );
        });
        if (first) await this.sendToRevision(orderId, dto.reason);
        return { ok: true, status: first ? 'REVISION' : 'DISPUTED' };
    }

    // Решение администратора по спору о приёмке

    async resolveRejection(orderId: string, justified: boolean, note: string) {
        const order = await this.prisma.order.findUnique({
            where: { id: orderId },
        });
        if (!order || order.status !== 'DISPUTED')
            throw new BadRequestException('Заказ не в статусе спора');
        await this.prisma.order.update({
            where: { id: orderId },
            data: { adminNote: note },
        });
        if (justified) {
            await this.prisma.$transaction((tx) =>
                logEvent(
                    tx,
                    orderId,
                    'DISPUTE_JUSTIFIED',
                    'Администратор признал замечания бизнеса обоснованными',
                ),
            );
            const last = await this.prisma.delivery.findFirst({
                where: { orderId, status: 'REJECTED' },
                orderBy: { createdAt: 'desc' },
            });
            await this.prisma.order.update({
                where: { id: orderId },
                data: { status: 'REVISION' },
            });
            await this.sendToRevision(orderId, last?.rejectReason ?? note);
        } else {
            await this.prisma.$transaction((tx) =>
                logEvent(
                    tx,
                    orderId,
                    'DISPUTE_UNJUSTIFIED',
                    'Администратор счёл доработку неоправданной, заказ считается выполненным',
                ),
            );
            await this.finalize(orderId);
        }
        return { ok: true };
    }

    // Завершение

    /** Приёмка: выплата исполнителю (с удержанием за просрочку), обучение или закрытие заказа */
    async finalize(orderId: string) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
                business: { include: { user: { select: { email: true } } } },
            },
        });
        if (!order.specialistId || !order.price || !order.specialistAmount) {
            throw new BadRequestException(
                'У заказа не определён исполнитель или цена',
            );
        }
        const deliveredAt = order.deliveredAt ?? new Date();
        const percent = latePercent(order.deadlineAt, deliveredAt, this.late);
        const breakdown = this.payments.breakdown(
            order.price,
            order.specialistAmount,
            percent,
        );
        const nextStatus = order.needTraining ? 'TRAINING' : 'COMPLETED';

        await this.prisma.$transaction(async (tx) => {
            await this.payments.release(tx, orderId, breakdown);
            await tx.delivery.updateMany({
                where: {
                    orderId,
                    status: { in: ['READY_FOR_BUSINESS', 'REJECTED'] },
                },
                data: { status: 'ACCEPTED' },
            });
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: nextStatus,
                    latePenaltyPercent: percent,
                    completedAt: new Date(),
                },
            });
            await tx.specialistProfile.update({
                where: { id: order.specialistId! },
                data: { completedOrders: { increment: 1 } },
            });
            if (order.needTraining && order.traineeName && order.traineePhone) {
                await tx.trainingRequest.upsert({
                    where: { orderId },
                    create: {
                        orderId,
                        traineeName: order.traineeName,
                        traineePhone: order.traineePhone,
                    },
                    update: {},
                });
            }
            await logEvent(
                tx,
                orderId,
                'ACCEPTED',
                percent > 0
                    ? `Работа принята. Из выплаты исполнителя удержано ${percent}% за просрочку, сумма направлена вам`
                    : 'Работа принята, исполнитель получил выплату',
                {
                    latePercent: percent,
                    compensation: breakdown.latePenalty.toString(),
                },
            );
        });
        await this.workflow.clearOrderTimers(orderId);

        if (percent === 0) {
            await this.coefficient.apply(
                order.specialistId,
                'success',
                orderId,
                order.difficulty,
            );
        }
        const title = order.title ?? 'Заказ';
        if (order.specialist) {
            await this.mail.notify(
                order.specialist.user.email,
                mails.orderAccepted(title, breakdown.specialistNet.toString()),
            );
        }
        await this.mail.notify(
            order.business.user.email,
            order.needTraining
                ? mails.trainingScheduled(title)
                : mails.orderCompleted(title),
        );
    }

    // helpers

    private async sendToRevision(orderId: string, reason: string) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
            },
        });
        await this.workflow.rearmDeadline(orderId);
        if (order.specialist) {
            await this.mail.notify(
                order.specialist.user.email,
                mails.revisionRequested(order.title ?? 'Заказ', reason),
            );
        }
    }

    private async loadForCheck(deliveryId: string) {
        return this.prisma.delivery.findUniqueOrThrow({
            where: { id: deliveryId },
            include: {
                order: {
                    include: {
                        specialist: {
                            include: { user: { select: { email: true } } },
                        },
                    },
                },
            },
        });
    }

    private async notifySpecialist(
        d: { order: { specialist: { user: { email: string } } | null } },
        mail: ReturnType<(typeof mails)['deliveryInfected']>,
    ) {
        if (d.order.specialist)
            await this.mail.notify(d.order.specialist.user.email, mail);
    }

    private async specialist(userId: string) {
        const p = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
            include: { user: { select: { email: true } } },
        });
        if (p.isBanned) throw new ForbiddenException('Аккаунт заблокирован');
        return p;
    }
}

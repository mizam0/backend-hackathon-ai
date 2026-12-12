import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { logEvent } from '../common/order-events';
import type { AppConfig } from '../config/app.config';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';

/** Общие шаги жизненного цикла заказа, нужные сразу нескольким модулям */
@Injectable()
export class WorkflowService {
    private readonly t: AppConfig['timers'];

    constructor(
        private prisma: PrismaService,
        private queue: QueueService,
        private mail: MailService,
        config: ConfigService,
    ) {
        this.t = config.getOrThrow<AppConfig['timers']>('timers');
    }

    /** Заказ оплачен и исполнитель назначен: запускаем работу и таймеры дедлайна */
    async startWork(orderId: string, resumed = false) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
                business: { include: { user: { select: { email: true } } } },
            },
        });
        const startedAt = new Date();
        const deadlineAt = new Date(
            startedAt.getTime() + (order.deadlineDays ?? 7) * 86_400_000,
        );

        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: {
                    status: 'IN_PROGRESS',
                    startedAt,
                    deadlineAt,
                    deadlineWarnedAt: null,
                    paymentDueAt: null,
                    paymentGraceUntil: null,
                    latePenaltyPercent: 0,
                    escalatedAt: null,
                },
            });
            await logEvent(
                tx,
                orderId,
                'WORK_STARTED',
                resumed
                    ? 'Новый исполнитель приступил к работе'
                    : 'Заказ оплачен, исполнитель приступил к работе',
                { deadlineAt: deadlineAt.toISOString() },
            );
        });

        const warnAt =
            deadlineAt.getTime() - this.t.deadlineWarnHours * 3_600_000;
        if (warnAt > Date.now()) {
            await this.queue.schedule(
                { kind: 'deadline-warn', orderId },
                warnAt - Date.now(),
            );
        }
        await this.queue.schedule(
            { kind: 'deadline-passed', orderId },
            deadlineAt.getTime() - Date.now(),
        );

        const title = order.title ?? 'Заказ';
        if (order.specialist) {
            await this.mail.notify(
                order.specialist.user.email,
                mails.paymentReceived(title),
            );
        }
        if (resumed) {
            await this.mail.notify(
                order.business.user.email,
                mails.workResumed(title),
            );
        }
    }

    /** Вернуть таймер просрочки, когда работа вернулась исполнителю; повторный варн не выдаётся */
    async rearmDeadline(orderId: string) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            select: { deadlineAt: true },
        });
        if (!order.deadlineAt) return;
        await this.queue.schedule(
            { kind: 'deadline-passed', orderId },
            order.deadlineAt.getTime() - Date.now(),
        );
    }

    /** Снять все таймеры, связанные с заказом */
    async clearOrderTimers(orderId: string) {
        for (const kind of [
            'payment-due',
            'payment-grace',
            'confirm-expire',
            'deadline-warn',
            'deadline-passed',
            'escalate-overdue',
        ] as const) {
            await this.queue.cancel({ kind, orderId });
        }
    }
}

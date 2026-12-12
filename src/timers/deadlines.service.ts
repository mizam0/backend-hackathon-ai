import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { logEvent } from '../common/order-events';
import type { AppConfig } from '../config/app.config';
import { DisciplineService } from '../discipline/discipline.service';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';

const WORKING = ['IN_PROGRESS', 'REVISION'] as const;

@Injectable()
export class DeadlinesService {
    private readonly t: AppConfig['timers'];

    constructor(
        private prisma: PrismaService,
        private discipline: DisciplineService,
        private queue: QueueService,
        private mail: MailService,
        config: ConfigService,
    ) {
        this.t = config.getOrThrow<AppConfig['timers']>('timers');
    }

    /** За сутки до дедлайна */
    async onWarn(orderId: string) {
        const order = await this.load(orderId);
        if (!order?.specialist || !this.isWorking(order.status)) return;
        await this.prisma.order.update({
            where: { id: orderId },
            data: { deadlineWarnedAt: new Date() },
        });
        await this.mail.notify(
            order.specialist.user.email,
            mails.deadlineSoon(
                order.title ?? 'Заказ',
                this.t.deadlineWarnHours,
            ),
        );
    }

    /** Дедлайн прошёл: варн сразу (один раз на заказ), письма, таймер эскалации в админку */
    async onPassed(orderId: string) {
        const order = await this.load(orderId);
        if (
            !order?.specialistId ||
            !order.specialist ||
            !this.isWorking(order.status)
        )
            return;
        if (order.deadlineAt && order.deadlineAt > new Date()) return;

        const title = order.title ?? 'Заказ';
        const alreadyWarned = await this.prisma.disciplineEvent.count({
            where: {
                specialistId: order.specialistId,
                orderId,
                type: 'DEADLINE_MISSED',
            },
        });
        if (!alreadyWarned) {
            await this.prisma.$transaction((tx) =>
                logEvent(
                    tx,
                    orderId,
                    'DEADLINE_PASSED',
                    'Исполнитель не уложился в срок, из его выплаты будет удержан процент в вашу пользу',
                ),
            );
            await this.discipline.warnNow(
                order.specialistId,
                'DEADLINE_MISSED',
                orderId,
                `Просрочен дедлайн по заказу «${title}»`,
            );
            await this.mail.notify(
                order.specialist.user.email,
                mails.deadlinePassed(title),
            );
            await this.mail.notify(
                order.business.user.email,
                mails.deadlinePassedBusiness(title),
            );
        }
        if (!order.escalatedAt) {
            await this.queue.schedule(
                { kind: 'escalate-overdue', orderId },
                this.t.adminEscalationDays * 86_400_000,
            );
        }
    }

    /** Почти полная просрочка: помечаем для админа, чтобы позвонил исполнителю */
    async onEscalate(orderId: string) {
        const order = await this.load(orderId);
        if (!order || !this.isWorking(order.status) || order.escalatedAt)
            return;
        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: { escalatedAt: new Date() },
            });
            await logEvent(
                tx,
                orderId,
                'ESCALATED',
                'Просрочка затянулась, заказ передан администратору',
            );
        });
    }

    private isWorking(status: string) {
        return (WORKING as readonly string[]).includes(status);
    }

    private load(orderId: string) {
        return this.prisma.order.findUnique({
            where: { id: orderId },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
                business: { include: { user: { select: { email: true } } } },
            },
        });
    }
}

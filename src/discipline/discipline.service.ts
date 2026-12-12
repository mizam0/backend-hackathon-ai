import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DisciplineType } from '@prisma/client';
import { daysFromNow } from '../common/money';
import type { AppConfig } from '../config/app.config';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PrismaService } from '../prisma/prisma.service';
import { CoefficientService } from './coefficient.service';

@Injectable()
export class DisciplineService {
    private readonly d: AppConfig['discipline'];
    private readonly t: AppConfig['timers'];

    constructor(
        private prisma: PrismaService,
        private coefficient: CoefficientService,
        private mail: MailService,
        config: ConfigService,
    ) {
        this.d = config.getOrThrow<AppConfig['discipline']>('discipline');
        this.t = config.getOrThrow<AppConfig['timers']>('timers');
    }

    /** Пропуск (24 ч без ответа): +1 в счётчик, каждые 3 — варн */
    async skip(
        specialistId: string,
        orderId: string,
        title: string,
        notify = true,
    ) {
        await this.record(specialistId, 'SKIP', orderId, 'Пропуск заказа');
        await this.coefficient.apply(specialistId, 'skip', orderId);
        await this.bumpCounter(specialistId, orderId);
        if (!notify) return;
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { id: specialistId },
            include: { user: { select: { email: true } } },
        });
        const m = mails.offerSkipped(title);
        await this.mail.send(profile.user.email, m.subject, m.title, m.body);
    }

    /** Отказ от заказа в статусе «свободен»: +1 в счётчик */
    async refusal(specialistId: string, orderId: string, reason: string) {
        await this.record(specialistId, 'REFUSAL', orderId, reason);
        await this.coefficient.apply(specialistId, 'refusal', orderId);
        await this.bumpCounter(specialistId, orderId);
    }

    /** Варн сразу: просрочка дедлайна, третий провал ИИ-проверки */
    async warnNow(
        specialistId: string,
        type: DisciplineType,
        orderId: string,
        reason: string,
    ) {
        await this.record(specialistId, type, orderId, reason);
        if (type === 'DEADLINE_MISSED') {
            await this.coefficient.apply(
                specialistId,
                'deadlineMissed',
                orderId,
            );
        }
        await this.issueWarn(specialistId, orderId, reason);
    }

    /** Число действующих варнов (сгорают через 90 дней) */
    activeWarns(specialistId: string) {
        return this.prisma.disciplineEvent.count({
            where: {
                specialistId,
                type: 'WARN',
                expiresAt: { gt: new Date() },
            },
        });
    }

    private record(
        specialistId: string,
        type: DisciplineType,
        orderId: string,
        note: string,
    ) {
        return this.prisma.disciplineEvent.create({
            data: { specialistId, type, orderId, note },
        });
    }

    private async bumpCounter(specialistId: string, orderId: string) {
        const profile = await this.prisma.specialistProfile.update({
            where: { id: specialistId },
            data: { skipCounter: { increment: 1 } },
            select: { skipCounter: true },
        });
        if (profile.skipCounter >= this.d.skipsPerWarn) {
            await this.prisma.specialistProfile.update({
                where: { id: specialistId },
                data: { skipCounter: 0 },
            });
            await this.issueWarn(
                specialistId,
                orderId,
                `${this.d.skipsPerWarn} пропуска или отказа подряд`,
            );
        }
    }

    private async issueWarn(
        specialistId: string,
        orderId: string,
        reason: string,
    ) {
        await this.prisma.disciplineEvent.create({
            data: {
                specialistId,
                type: 'WARN',
                orderId,
                note: reason,
                expiresAt: daysFromNow(this.t.warnTtlDays),
            },
        });
        await this.coefficient.apply(specialistId, 'warn', orderId);
        const count = await this.activeWarns(specialistId);
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { id: specialistId },
            include: { user: { select: { email: true } } },
        });
        const w = mails.warnIssued(count, reason);
        await this.mail.send(profile.user.email, w.subject, w.title, w.body);

        if (count >= this.d.warnsForBan && !profile.isBanned) {
            await this.prisma.specialistProfile.update({
                where: { id: specialistId },
                data: {
                    isBanned: true,
                    bannedAt: new Date(),
                    isAvailable: false,
                },
            });
            await this.record(
                specialistId,
                'BAN',
                orderId,
                'Набрано 3 предупреждения',
            );
            await this.coefficient.apply(specialistId, 'ban', orderId);
            const b = mails.banned();
            await this.mail.send(
                profile.user.email,
                b.subject,
                b.title,
                b.body,
            );
        }
    }

    // Апелляции

    async status(userId: string) {
        const p = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
            select: {
                id: true,
                isBanned: true,
                skipCounter: true,
                nextAppealAt: true,
            },
        });
        const [warns, appeals] = await Promise.all([
            this.prisma.disciplineEvent.findMany({
                where: {
                    specialistId: p.id,
                    type: 'WARN',
                    expiresAt: { gt: new Date() },
                },
                orderBy: { createdAt: 'desc' },
                select: {
                    note: true,
                    createdAt: true,
                    expiresAt: true,
                    orderId: true,
                },
            }),
            this.prisma.appeal.findMany({
                where: { specialistId: p.id },
                orderBy: { createdAt: 'desc' },
                take: 10,
            }),
        ]);
        return {
            isBanned: p.isBanned,
            skipCounter: p.skipCounter,
            skipsPerWarn: this.d.skipsPerWarn,
            warns,
            nextAppealAt: p.nextAppealAt,
            appeals,
        };
    }

    async appeal(userId: string, text: string) {
        const p = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
        });
        if (!p.isBanned)
            throw new BadRequestException('Аккаунт не заблокирован');
        if (p.nextAppealAt && p.nextAppealAt > new Date()) {
            throw new BadRequestException(
                `Следующую апелляцию можно подать после ${p.nextAppealAt.toLocaleDateString('ru-RU')}`,
            );
        }
        const pending = await this.prisma.appeal.count({
            where: { specialistId: p.id, status: 'PENDING' },
        });
        if (pending)
            throw new BadRequestException(
                'Предыдущая апелляция ещё рассматривается',
            );
        return this.prisma.appeal.create({
            data: { specialistId: p.id, text },
        });
    }

    /** Решение админа: одобрить — снять бан и обнулить варны, отклонить — запрет на месяц */
    async resolveAppeal(appealId: string, approve: boolean, note: string) {
        const appeal = await this.prisma.appeal.findUnique({
            where: { id: appealId },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
            },
        });
        if (!appeal || appeal.status !== 'PENDING') {
            throw new BadRequestException(
                'Апелляция не найдена или уже рассмотрена',
            );
        }
        const email = appeal.specialist.user.email;
        if (approve) {
            await this.prisma.$transaction([
                this.prisma.appeal.update({
                    where: { id: appealId },
                    data: {
                        status: 'APPROVED',
                        adminNote: note,
                        resolvedAt: new Date(),
                    },
                }),
                this.prisma.specialistProfile.update({
                    where: { id: appeal.specialistId },
                    data: {
                        isBanned: false,
                        bannedAt: null,
                        skipCounter: 0,
                        nextAppealAt: null,
                    },
                }),
                this.prisma.disciplineEvent.updateMany({
                    where: {
                        specialistId: appeal.specialistId,
                        type: 'WARN',
                        expiresAt: { gt: new Date() },
                    },
                    data: { expiresAt: new Date() },
                }),
                this.prisma.disciplineEvent.create({
                    data: {
                        specialistId: appeal.specialistId,
                        type: 'UNBAN',
                        note,
                    },
                }),
            ]);
            const m = mails.appealApproved();
            await this.mail.send(email, m.subject, m.title, m.body);
        } else {
            await this.prisma.$transaction([
                this.prisma.appeal.update({
                    where: { id: appealId },
                    data: {
                        status: 'REJECTED',
                        adminNote: note,
                        resolvedAt: new Date(),
                    },
                }),
                this.prisma.specialistProfile.update({
                    where: { id: appeal.specialistId },
                    data: {
                        nextAppealAt: daysFromNow(this.t.appealCooldownDays),
                    },
                }),
            ]);
            const m = mails.appealRejected(note);
            await this.mail.send(email, m.subject, m.title, m.body);
        }
        return { ok: true };
    }
}

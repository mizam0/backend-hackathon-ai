import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { clamp } from '../common/money';
import type { AppConfig } from '../config/app.config';
import { PrismaService } from '../prisma/prisma.service';

export type CoefficientReason =
    'success' | 'skip' | 'refusal' | 'deadlineMissed' | 'warn' | 'ban';

const LABELS: Record<CoefficientReason, string> = {
    success: 'Успешно выполненный заказ',
    skip: 'Пропуск заказа',
    refusal: 'Отказ от заказа',
    deadlineMissed: 'Просрочка дедлайна',
    warn: 'Предупреждение',
    ban: 'Блокировка',
};

@Injectable()
export class CoefficientService {
    private readonly cfg: AppConfig['coefficient'];

    constructor(
        private prisma: PrismaService,
        config: ConfigService,
    ) {
        this.cfg = config.getOrThrow<AppConfig['coefficient']>('coefficient');
    }

    /** Прибавка за успешный заказ: крупный (по сложности) даёт двойной шаг */
    successDelta(difficulty: number | null) {
        return (difficulty ?? 0) >= this.cfg.bigOrderDifficulty
            ? this.cfg.bigOrderStep
            : this.cfg.successStep;
    }

    /**
     * Изменение коэффициента с записью в журнал.
     * Выше 0.8 коэффициент растёт только за успешные заказы, общий максимум 1.
     */
    async apply(
        specialistId: string,
        reason: CoefficientReason,
        orderId?: string,
        difficulty?: number | null,
    ) {
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { id: specialistId },
            select: { coefficient: true },
        });
        const delta =
            reason === 'success'
                ? this.successDelta(difficulty ?? null)
                : this.cfg[reason];
        const before = profile.coefficient;
        const after =
            Math.round(clamp(before + delta, 0, this.cfg.max) * 10_000) /
            10_000;

        await this.prisma.$transaction([
            this.prisma.specialistProfile.update({
                where: { id: specialistId },
                data: { coefficient: after },
            }),
            this.prisma.coefficientLog.create({
                data: {
                    specialistId,
                    orderId,
                    delta: Math.round((after - before) * 10_000) / 10_000,
                    before,
                    after,
                    reason: LABELS[reason],
                },
            }),
        ]);
        return { before, after, delta: after - before };
    }
}

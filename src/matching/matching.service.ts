import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { OrderStatus } from '@prisma/client';
import { clamp } from '../common/money';
import { subRangesAround } from '../common/ranges';
import type { AppConfig } from '../config/app.config';
import { LlmService } from '../llm/llm.service';
import { PrismaService } from '../prisma/prisma.service';

/** Статусы, в которых заказ считается «текущим в работе» у исполнителя */
export const BUSY_ORDER_STATUSES: OrderStatus[] = [
    'PRICE_REVIEW',
    'AWAITING_BUSINESS_CONFIRM',
    'AWAITING_PAYMENT',
    'PAYMENT_OVERDUE',
    'IN_PROGRESS',
    'DELIVERY_CHECK',
    'AWAITING_BUSINESS_REVIEW',
    'REVISION',
    'DISPUTED',
    'NEEDS_ADMIN',
];

export interface Candidate {
    specialistId: string;
    coefficient: number;
    x1: number;
    x2: number;
    x3: number;
    score: number;
    summary: string;
    skills: { slug: string; name: string; level: number }[];
}

export interface MatchTarget {
    orderId: string;
    title: string | null;
    technicalSpec: string | null;
    difficulty: number | null;
    skillSlugs: string[];
}

const SELECT_SYSTEM = `Ты — модуль подбора исполнителя на платформе внедрения ИИ. Тебе приходят ТЗ задачи и список кандидатов, уже отобранных и отсортированных по формуле (score = 0.6·x1 + 0.3·x2 + 0.1·x3, где x1 — давно ли исполнитель получал заказ, x2 — коэффициент, x3 — дисциплина).
Выбери ОДНОГО самого подходящего исполнителя: учитывай соответствие навыков и их уровней задаче, описание опыта, а также score (чем выше, тем лучше при прочих равных).
Формат ответа: {"specialistId": "<id из списка>", "reason": "короткое обоснование на русском"}`;

@Injectable()
export class MatchingService {
    private readonly log = new Logger(MatchingService.name);
    private readonly cfg: AppConfig['matching'];

    constructor(
        private prisma: PrismaService,
        private llm: LlmService,
        config: ConfigService,
    ) {
        this.cfg = config.getOrThrow<AppConfig['matching']>('matching');
    }

    /** Выбрать исполнителя для заказа; null — подходящих нет */
    async pick(target: MatchTarget, excludeIds: string[]) {
        const candidates = await this.candidates(target, excludeIds);
        if (!candidates.length) return null;

        const top = candidates.slice(0, this.cfg.topN);
        let chosen = top[0];
        let reason = 'Лучший результат по формуле подбора';

        if (top.length > 1) {
            try {
                const res = await this.llm.json({
                    role: 'SPECIALIST',
                    purpose: 'matching.select',
                    system: SELECT_SYSTEM,
                    user: {
                        task: {
                            title: target.title,
                            technicalSpec: target.technicalSpec,
                            difficulty: target.difficulty,
                            requiredSkills: target.skillSlugs,
                        },
                        candidates: top.map((c) => ({
                            specialistId: c.specialistId,
                            score: Number(c.score.toFixed(3)),
                            coefficient: c.coefficient,
                            summary: c.summary,
                            skills: c.skills,
                        })),
                    },
                    parse: (raw) => {
                        const r = raw as {
                            specialistId?: unknown;
                            reason?: unknown;
                        };
                        const found = top.find(
                            (c) => c.specialistId === r?.specialistId,
                        );
                        if (!found)
                            throw new Error(
                                'specialistId не из списка кандидатов',
                            );
                        return {
                            found,
                            reason:
                                typeof r.reason === 'string' ? r.reason : '',
                        };
                    },
                });
                chosen = res.found;
                reason = res.reason || reason;
            } catch (e) {
                this.log.warn(
                    `ИИ не выбрал исполнителя, берём первого по формуле: ${e}`,
                );
            }
        }
        return { candidate: chosen, reason };
    }

    /** Кандидаты, отсортированные по score. Если в под-отрезке пусто — расширяем на соседние */
    async candidates(
        target: MatchTarget,
        excludeIds: string[],
    ): Promise<Candidate[]> {
        const pool = await this.prisma.specialistProfile.findMany({
            where: {
                id: { notIn: excludeIds },
                isAvailable: true,
                isBanned: false,
                verificationStatus: 'APPROVED',
                brief: { status: 'COMPLETED' },
                orders: { none: { status: { in: BUSY_ORDER_STATUSES } } },
                assignments: {
                    none: { status: { in: ['OFFERED', 'DISPUTING'] } },
                },
                ...(target.skillSlugs.length
                    ? {
                          skills: {
                              some: {
                                  level: { gte: this.cfg.minSkillLevel },
                                  skill: { slug: { in: target.skillSlugs } },
                              },
                          },
                      }
                    : {}),
            },
            include: {
                skills: { include: { skill: true } },
            },
        });
        if (!pool.length) return [];

        const difficulty = target.difficulty ?? 0.3;
        let eligible: typeof pool = [];
        for (const [from, to] of subRangesAround(difficulty)) {
            eligible = pool.filter(
                (p) =>
                    p.coefficient >= from &&
                    (p.coefficient < to || (to >= 1 && p.coefficient <= to)),
            );
            if (eligible.length) break;
        }
        if (!eligible.length) return [];

        const trust = await this.trust(eligible.map((p) => p.id));
        const now = Date.now();
        const { a, b, c, idleDaysCap } = this.cfg;

        return eligible
            .map((p): Candidate => {
                // x1: чем дольше нет заказов, тем выше (новичок без заказов = максимум)
                const idleDays = p.lastOrderAt
                    ? (now - p.lastOrderAt.getTime()) / 86_400_000
                    : idleDaysCap;
                const x1 = clamp(idleDays / idleDaysCap, 0, 1);
                const x2 = clamp(p.coefficient, 0, 1);
                const x3 = trust.get(p.id) ?? 1;
                return {
                    specialistId: p.id,
                    coefficient: p.coefficient,
                    x1,
                    x2,
                    x3,
                    score: a * x1 + b * x2 + c * x3,
                    summary: p.description ?? '',
                    skills: p.skills.map((s) => ({
                        slug: s.skill.slug,
                        name: s.skill.name,
                        level: s.level,
                    })),
                };
            })
            .sort((l, r) => r.score - l.score);
    }

    /**
     * x3 = 1 − штраф. Штраф растёт от действующих варнов, недавних пропусков/отказов/просрочек
     * и медленных ответов (среднее время ответа относительно 24 часов).
     */
    private async trust(ids: string[]) {
        const since = new Date(Date.now() - 90 * 86_400_000);
        const [warns, bad, responses] = await Promise.all([
            this.prisma.disciplineEvent.groupBy({
                by: ['specialistId'],
                where: {
                    specialistId: { in: ids },
                    type: 'WARN',
                    expiresAt: { gt: new Date() },
                },
                _count: true,
            }),
            this.prisma.disciplineEvent.groupBy({
                by: ['specialistId'],
                where: {
                    specialistId: { in: ids },
                    type: { in: ['SKIP', 'REFUSAL', 'DEADLINE_MISSED'] },
                    createdAt: { gt: since },
                },
                _count: true,
            }),
            this.prisma.assignment.findMany({
                where: {
                    specialistId: { in: ids },
                    respondedAt: { not: null },
                    status: { in: ['ACCEPTED', 'DECLINED'] },
                },
                orderBy: { respondedAt: 'desc' },
                take: ids.length * 10,
                select: {
                    specialistId: true,
                    offeredAt: true,
                    respondedAt: true,
                },
            }),
        ]);

        const warnMap = new Map(warns.map((w) => [w.specialistId, w._count]));
        const badMap = new Map(bad.map((w) => [w.specialistId, w._count]));
        const speed = new Map<string, number[]>();
        for (const r of responses) {
            const hours =
                (r.respondedAt!.getTime() - r.offeredAt.getTime()) / 3_600_000;
            speed.set(r.specialistId, [
                ...(speed.get(r.specialistId) ?? []),
                hours,
            ]);
        }

        return new Map(
            ids.map((id) => {
                const times = speed.get(id) ?? [];
                const avg = times.length
                    ? times.reduce((s, v) => s + v, 0) / times.length
                    : 0;
                const penalty =
                    (warnMap.get(id) ?? 0) * 0.25 +
                    (badMap.get(id) ?? 0) * 0.08 +
                    clamp(avg / 24, 0, 1) * 0.3;
                return [id, clamp(1 - penalty, 0, 1)] as const;
            }),
        );
    }
}

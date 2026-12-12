import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { clamp } from '../common/money';
import { LlmService } from '../llm/llm.service';
import { PrismaService } from '../prisma/prisma.service';
import {
    EVALUATE_SYSTEM,
    MAX_AI_QUESTIONS,
    QUESTIONS_SYSTEM,
    SPECIALIST_BASE_QUESTIONS,
} from './specialist-briefs.constants';
import { SubmitAnswersDto, SubmitBaseDto } from './specialist-briefs.dto';

type AiQuestion = { id: string; question: string; answer: string | null };

@Injectable()
export class SpecialistBriefsService {
    constructor(
        private prisma: PrismaService,
        private llm: LlmService,
    ) {}

    questions() {
        return SPECIALIST_BASE_QUESTIONS;
    }

    async get(userId: string) {
        const profile = await this.profile(userId);
        return this.prisma.specialistBrief.findUnique({
            where: { specialistId: profile.id },
        });
    }

    /** Шаг 1: базовые ответы + навыки → вопросы ИИ */
    async submitBase(userId: string, dto: SubmitBaseDto) {
        const profile = await this.profile(userId);

        const skills = await this.prisma.skill.findMany({
            where: { id: { in: dto.skills.map((s) => s.skillId) } },
            select: { id: true, name: true },
        });
        if (skills.length !== new Set(dto.skills.map((s) => s.skillId)).size) {
            throw new BadRequestException('Часть выбранных навыков не найдена');
        }
        const nameById = new Map(skills.map((s) => [s.id, s.name]));

        const baseAnswers = [
            {
                key: 'experience',
                question: SPECIALIST_BASE_QUESTIONS[0].question,
                answer: dto.experience,
            },
            {
                key: 'projects',
                question: SPECIALIST_BASE_QUESTIONS[1].question,
                answer: dto.projects,
            },
        ];

        await this.prisma.$transaction([
            this.prisma.specialistProfile.update({
                where: { id: profile.id },
                data: {
                    displayName: dto.displayName,
                    contact: dto.contact,
                    specialistType: dto.specialistType,
                },
            }),
            this.prisma.specialistSkill.deleteMany({
                where: { specialistId: profile.id },
            }),
            this.prisma.specialistSkill.createMany({
                data: dto.skills.map((s) => ({
                    specialistId: profile.id,
                    skillId: s.skillId,
                    level: s.level,
                })),
            }),
            this.prisma.portfolioLink.deleteMany({
                where: { specialistId: profile.id },
            }),
            this.prisma.portfolioLink.createMany({
                data: (dto.links ?? []).map((url) => ({
                    specialistId: profile.id,
                    url,
                })),
            }),
        ]);

        const generated = await this.llm.json({
            role: 'SPECIALIST',
            purpose: 'specialist.questions',
            system: QUESTIONS_SYSTEM,
            user: {
                baseAnswers,
                skills: dto.skills.map((s) => ({
                    name: nameById.get(s.skillId),
                    level: s.level,
                })),
                links: dto.links ?? [],
            },
            temperature: 0.4,
            parse: parseQuestions,
        });

        const aiQuestions: AiQuestion[] = generated.map((question) => ({
            id: randomUUID(),
            question,
            answer: null,
        }));

        return this.prisma.specialistBrief.upsert({
            where: { specialistId: profile.id },
            create: {
                specialistId: profile.id,
                status: 'QUESTIONS_READY',
                baseAnswers,
                aiQuestions,
            },
            update: {
                status: 'QUESTIONS_READY',
                baseAnswers,
                aiQuestions,
                aiSummary: null,
                aiScore: null,
                aiExplanation: null,
            },
        });
    }

    /** Шаг 2: ответы на вопросы ИИ → описание и стартовый коэффициент */
    async submitAnswers(userId: string, dto: SubmitAnswersDto) {
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
            include: {
                skills: { include: { skill: true } },
                links: true,
                brief: true,
            },
        });
        const brief = profile.brief;
        if (!brief || brief.status !== 'QUESTIONS_READY') {
            throw new BadRequestException(
                'Сначала заполните базовые вопросы брифа',
            );
        }

        const given = new Map(dto.answers.map((a) => [a.id, a.answer.trim()]));
        const aiQuestions = (brief.aiQuestions as AiQuestion[]).map((q) => ({
            ...q,
            answer: given.get(q.id) || null,
        }));

        const evaluation = await this.llm.json({
            role: 'SPECIALIST',
            purpose: 'specialist.evaluate',
            system: EVALUATE_SYSTEM,
            user: {
                baseAnswers: brief.baseAnswers,
                aiQuestions,
                skills: profile.skills.map((s) => ({
                    name: s.skill.name,
                    level: s.level,
                })),
                links: profile.links.map((l) => l.url),
            },
            parse: parseEvaluation,
        });

        // Потолок ИИ — 0.8. Выше только за успешные заказы
        const score = clamp(evaluation.score, 0, 0.8);

        const [updated] = await this.prisma.$transaction([
            this.prisma.specialistBrief.update({
                where: { id: brief.id },
                data: {
                    status: 'COMPLETED',
                    aiQuestions,
                    aiSummary: evaluation.summary,
                    aiScore: score,
                    aiExplanation: evaluation.explanation,
                },
            }),
            this.prisma.specialistProfile.update({
                where: { id: profile.id },
                data: { coefficient: score, description: evaluation.summary },
            }),
            this.prisma.coefficientLog.create({
                data: {
                    specialistId: profile.id,
                    delta: score - profile.coefficient,
                    before: profile.coefficient,
                    after: score,
                    reason: 'Первичная оценка по брифу',
                },
            }),
        ]);
        return updated;
    }

    private profile(userId: string) {
        return this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
        });
    }
}

function parseQuestions(raw: unknown): string[] {
    const list = (raw as { questions?: { question?: unknown }[] })?.questions;
    if (!Array.isArray(list) || !list.length)
        throw new Error('нет массива questions');
    const out = list
        .map((q) => (typeof q === 'string' ? q : q?.question))
        .filter(
            (q): q is string => typeof q === 'string' && q.trim().length > 3,
        )
        .slice(0, MAX_AI_QUESTIONS);
    if (!out.length) throw new Error('вопросы пусты');
    return out;
}

function parseEvaluation(raw: unknown) {
    const r = raw as {
        score?: unknown;
        summary?: unknown;
        explanation?: unknown;
    };
    const score = Number(r?.score);
    if (!Number.isFinite(score)) throw new Error('score не число');
    if (typeof r.summary !== 'string' || r.summary.length < 20)
        throw new Error('нет summary');
    return {
        score,
        summary: r.summary,
        explanation: typeof r.explanation === 'string' ? r.explanation : '',
    };
}

import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { clamp } from '../common/money';
import { rangeFor } from '../common/ranges';
import type { AppConfig } from '../config/app.config';
import { LlmService } from '../llm/llm.service';
import { PrismaService } from '../prisma/prisma.service';
import {
    BUSINESS_BASE_QUESTIONS,
    BUSINESS_QUESTIONS_SYSTEM,
    MAX_AI_QUESTIONS,
    SOLUTIONS_SYSTEM,
} from './business-briefs.constants';
import { CreateBriefDto, SubmitBriefAnswersDto } from './business-briefs.dto';
import { sanitizeDays, sanitizePrice } from './pricing';

type AiQuestion = { id: string; question: string; answer: string | null };

interface RawSolution {
    title: string;
    description: string;
    expectedBenefit: string;
    difficulty: number;
    price: number;
    deadlineDays: number;
    technicalSpec: string;
    skills: string[];
}

@Injectable()
export class BusinessBriefsService {
    private readonly cfg: AppConfig['business'];

    constructor(
        private prisma: PrismaService,
        private llm: LlmService,
        config: ConfigService,
    ) {
        this.cfg = config.getOrThrow<AppConfig['business']>('business');
    }

    questions() {
        return BUSINESS_BASE_QUESTIONS;
    }

    async list(userId: string) {
        const business = await this.business(userId);
        return this.prisma.businessBrief.findMany({
            where: { businessId: business.id },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                status: true,
                createdAt: true,
                order: { select: { id: true, status: true, title: true } },
            },
        });
    }

    async get(userId: string, briefId: string) {
        const business = await this.business(userId);
        const brief = await this.prisma.businessBrief.findFirst({
            where: { id: briefId, businessId: business.id },
            include: {
                solutions: {
                    orderBy: { price: 'asc' },
                    omit: {
                        rangeFrom: true,
                        rangeTo: true,
                        subFrom: true,
                        subTo: true,
                        skillSlugs: true,
                    },
                },
                order: { select: { id: true, status: true } },
            },
        });
        if (!brief) throw new NotFoundException('Бриф не найден');
        return brief;
    }

    /** Шаг 1: три базовых ответа → уточняющие вопросы ИИ. Новый бриф = новый заказ в будущем */
    async create(userId: string, dto: CreateBriefDto) {
        const business = await this.business(userId);
        const baseAnswers = [
            {
                key: 'pain',
                question: BUSINESS_BASE_QUESTIONS[0].question,
                answer: dto.pain,
            },
            {
                key: 'scale',
                question: BUSINESS_BASE_QUESTIONS[1].question,
                answer: dto.scale,
            },
            {
                key: 'success',
                question: BUSINESS_BASE_QUESTIONS[2].question,
                answer: dto.success,
            },
        ];

        const questions = await this.llm.json({
            role: 'BUSINESS',
            purpose: 'business.questions',
            system: BUSINESS_QUESTIONS_SYSTEM,
            user: { baseAnswers },
            temperature: 0.4,
            parse: parseQuestions,
        });
        const aiQuestions: AiQuestion[] = questions.map((question) => ({
            id: randomUUID(),
            question,
            answer: null,
        }));

        return this.prisma.businessBrief.create({
            data: {
                businessId: business.id,
                status: 'QUESTIONS_READY',
                baseAnswers,
                aiQuestions,
            },
            select: { id: true, status: true, aiQuestions: true },
        });
    }

    /** Шаг 2: ответы на вопросы ИИ + обучение → 2–3 решения, создаётся заказ */
    async submitAnswers(
        userId: string,
        briefId: string,
        dto: SubmitBriefAnswersDto,
    ) {
        const business = await this.business(userId);
        const brief = await this.prisma.businessBrief.findFirst({
            where: { id: briefId, businessId: business.id },
        });
        if (!brief) throw new NotFoundException('Бриф не найден');
        if (brief.status !== 'QUESTIONS_READY') {
            throw new BadRequestException(
                'Бриф уже обработан или не готов к ответам',
            );
        }

        const given = new Map(dto.answers.map((a) => [a.id, a.answer.trim()]));
        const aiQuestions = (brief.aiQuestions as AiQuestion[]).map((q) => ({
            ...q,
            answer: given.get(q.id) || null,
        }));

        const skills = await this.prisma.skill.findMany({
            select: { slug: true },
        });
        const allowed = new Set(skills.map((s) => s.slug));

        const raw = await this.llm.json({
            role: 'BUSINESS',
            purpose: 'business.solutions',
            system: SOLUTIONS_SYSTEM([...allowed]),
            user: { baseAnswers: brief.baseAnswers, aiQuestions },
            temperature: 0.5,
            parse: (r) => parseSolutions(r),
        });

        const solutions = raw.map((s) => {
            const difficulty = clamp(s.difficulty, 0, 1);
            const slugs = s.skills.filter((x) => allowed.has(x));
            return {
                briefId: brief.id,
                title: s.title,
                description: s.description,
                expectedBenefit: s.expectedBenefit,
                difficulty,
                ...rangeFor(difficulty),
                price: sanitizePrice(s.price, difficulty, this.cfg),
                deadlineDays: sanitizeDays(s.deadlineDays, difficulty),
                technicalSpec: s.technicalSpec,
                skillSlugs: slugs,
            };
        });

        await this.prisma.$transaction([
            this.prisma.businessBrief.update({
                where: { id: brief.id },
                data: {
                    status: 'COMPLETED',
                    aiQuestions,
                    needTraining: dto.needTraining,
                    traineeName: dto.needTraining ? dto.traineeName : null,
                    traineePhone: dto.needTraining ? dto.traineePhone : null,
                },
            }),
            this.prisma.solution.createMany({ data: solutions }),
            this.prisma.order.create({
                data: {
                    businessId: business.id,
                    briefId: brief.id,
                    status: 'SOLUTIONS_PENDING',
                    commissionRate: this.cfg.commissionRate,
                    needTraining: dto.needTraining,
                    traineeName: dto.needTraining ? dto.traineeName : null,
                    traineePhone: dto.needTraining ? dto.traineePhone : null,
                },
            }),
        ]);
        return this.get(userId, brief.id);
    }

    private async business(userId: string) {
        return this.prisma.businessProfile.findUniqueOrThrow({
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

function parseSolutions(raw: unknown): RawSolution[] {
    const list = (raw as { solutions?: unknown[] })?.solutions;
    if (!Array.isArray(list) || list.length < 1)
        throw new Error('нет массива solutions');
    return list.slice(0, 3).map((item, i) => {
        const s = item as Record<string, unknown>;
        const str = (k: string) => {
            if (typeof s[k] !== 'string' || !s[k].trim())
                throw new Error(`solutions[${i}].${k} не строка`);
            return s[k].trim();
        };
        const num = (k: string) => {
            const n = Number(s[k]);
            if (!Number.isFinite(n))
                throw new Error(`solutions[${i}].${k} не число`);
            return n;
        };
        return {
            title: str('title'),
            description: str('description'),
            expectedBenefit: str('expectedBenefit'),
            difficulty: num('difficulty'),
            price: num('price'),
            deadlineDays: num('deadlineDays'),
            technicalSpec: str('technicalSpec'),
            skills: Array.isArray(s.skills)
                ? s.skills.filter((x): x is string => typeof x === 'string')
                : [],
        };
    });
}

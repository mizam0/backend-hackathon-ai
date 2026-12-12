const num = (v: string | undefined, d: number) => {
    const n = Number(v);
    return v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

// Все бизнес-константы в одном месте, переопределяются через .env
export const appConfig = () => ({
    business: {
        commissionRate: num(process.env.COMMISSION_RATE, 0.2),
        trainingSurcharge: num(process.env.TRAINING_SURCHARGE, 5000),
        minPrice: num(process.env.MIN_PRICE, 3000),
        maxPrice: num(process.env.MAX_PRICE, 3_000_000),
        pricePerComplexity: num(process.env.PRICE_PER_COMPLEXITY, 150_000),
        priceTolerance: num(process.env.PRICE_TOLERANCE, 0.5),
    },
    timers: {
        specialistResponseHours: num(process.env.SPECIALIST_RESPONSE_HOURS, 24),
        disputeWindowHours: num(process.env.DISPUTE_WINDOW_HOURS, 6),
        paymentHours: num(process.env.PAYMENT_HOURS, 12),
        paymentGraceHours: num(process.env.PAYMENT_GRACE_HOURS, 12),
        deadlineWarnHours: num(process.env.DEADLINE_WARN_HOURS, 24),
        offerRemindHours: num(process.env.OFFER_REMIND_HOURS, 18),
        confirmTermsHours: num(process.env.CONFIRM_TERMS_HOURS, 24),
        noCandidateRetryMinutes: num(
            process.env.NO_CANDIDATE_RETRY_MINUTES,
            30,
        ),
        adminEscalationDays: num(process.env.ADMIN_ESCALATION_DAYS, 3),
        appealCooldownDays: num(process.env.APPEAL_COOLDOWN_DAYS, 30),
        warnTtlDays: num(process.env.WARN_TTL_DAYS, 90),
    },
    late: {
        percentPerDay: num(process.env.LATE_PERCENT_PER_DAY, 5),
        maxPercent: num(process.env.LATE_MAX_PERCENT, 50),
    },
    compensation: {
        // доля цены заказа, которую бизнесу возмещает платформа из своей комиссии
        reassignRate: 0.1,
        // доля комиссии платформы, возвращаемая бизнесу при третьем провале ИИ-проверки
        aiFailCommissionShare: 0.5,
    },
    discipline: {
        skipsPerWarn: 3,
        warnsForBan: 3,
        maxSearchAttempts: num(process.env.MAX_SEARCH_ATTEMPTS, 5),
        maxAiFails: 3,
    },
    coefficient: {
        aiMax: 0.8,
        max: 1,
        successStep: 0.005,
        bigOrderStep: 0.01,
        bigOrderDifficulty: 0.6,
        skip: -0.002,
        refusal: -0.003,
        deadlineMissed: -0.01,
        warn: -0.01,
        ban: -0.03,
    },
    matching: {
        a: 0.6,
        b: 0.3,
        c: 0.1,
        idleDaysCap: num(process.env.IDLE_DAYS_CAP, 30),
        topN: num(process.env.MATCH_TOP_N, 5),
        minSkillLevel: num(process.env.MIN_SKILL_LEVEL, 1),
    },
    uploads: {
        maxZipBytes: num(process.env.MAX_ZIP_BYTES, 500 * 1024 * 1024),
        urlTtlSeconds: 900,
    },
});

export type AppConfig = ReturnType<typeof appConfig>;

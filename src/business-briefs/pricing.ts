import { clamp } from '../common/money';
import type { AppConfig } from '../config/app.config';

/**
 * Базовая цена по сложности. Это санитарная проверка ответа ИИ:
 * если цена вне допуска или нереальна — берём расчётную.
 */
export function referencePrice(difficulty: number, cfg: AppConfig['business']) {
    const base = cfg.minPrice + difficulty * cfg.pricePerComplexity;
    return clamp(Math.round(base), cfg.minPrice, cfg.maxPrice);
}

export function sanitizePrice(
    aiPrice: number,
    difficulty: number,
    cfg: AppConfig['business'],
) {
    const ref = referencePrice(difficulty, cfg);
    const ok =
        Number.isFinite(aiPrice) &&
        aiPrice >= ref * (1 - cfg.priceTolerance) &&
        aiPrice <= ref * (1 + cfg.priceTolerance * 2);
    const price = ok ? aiPrice : ref;
    return Math.round(clamp(price, cfg.minPrice, cfg.maxPrice) / 100) * 100;
}

/** Срок в днях: разумные границы, зависящие от сложности */
export function sanitizeDays(aiDays: number, difficulty: number) {
    const min = Math.max(2, Math.round(2 + difficulty * 8));
    const max = Math.round(14 + difficulty * 76);
    return Number.isFinite(aiDays)
        ? Math.round(clamp(aiDays, min, max))
        : Math.round((min + max) / 2);
}

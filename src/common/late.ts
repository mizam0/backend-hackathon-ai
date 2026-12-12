import type { AppConfig } from '../config/app.config';

/** Процент удержания с выплаты исполнителя за просрочку: за каждый начатый день */
export function latePercent(
    deadlineAt: Date | null,
    at: Date,
    cfg: AppConfig['late'],
) {
    if (!deadlineAt || at <= deadlineAt) return 0;
    const days = Math.ceil((at.getTime() - deadlineAt.getTime()) / 86_400_000);
    return Math.min(cfg.maxPercent, days * cfg.percentPerDay);
}

import type { Prisma, Solution } from '@prisma/client';
import { rub } from '../common/money';

/**
 * Условия заказа по выбранному варианту решения.
 * price — полная цена для бизнеса (+ фиксированная надбавка за обучение),
 * specialistAmount — доля исполнителя (цена решения минус комиссия, без надбавки).
 */
export function termsFromSolution(
    solution: Pick<Solution, 'price' | 'deadlineDays'>,
    commissionRate: number,
    trainingSurcharge: number,
): {
    price: Prisma.Decimal;
    specialistAmount: Prisma.Decimal;
    deadlineDays: number;
} {
    return {
        price: rub(solution.price.plus(trainingSurcharge)),
        specialistAmount: rub(solution.price.mul(1 - commissionRate)),
        deadlineDays: solution.deadlineDays,
    };
}

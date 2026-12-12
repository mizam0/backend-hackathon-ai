import { Prisma } from '@prisma/client';

export const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

/** Округление до рублей */
export const rub = (v: Prisma.Decimal.Value) =>
    D(v).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);

/** Доля разработчика от цены для бизнеса (цена − комиссия) */
export const specialistShare = (
    price: Prisma.Decimal.Value,
    commission: number,
) => rub(D(price).mul(1 - commission));

export const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v));

export const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000);
export const daysFromNow = (d: number) => new Date(Date.now() + d * 86_400_000);

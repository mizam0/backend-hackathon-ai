import type { Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, 'orderEvent'>;

/** Запись в историю заказа (видна на странице заказа) */
export const logEvent = (
    db: Db,
    orderId: string,
    type: string,
    message: string,
    data?: Prisma.InputJsonValue,
) => db.orderEvent.create({ data: { orderId, type, message, data } });

import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { D, rub } from '../common/money';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentGateway } from './payment-gateway';

type Tx = Prisma.TransactionClient;

export interface PayoutBreakdown {
    gross: Prisma.Decimal; // сколько платил бизнес
    commission: Prisma.Decimal;
    specialistBase: Prisma.Decimal; // доля исполнителя до штрафов
    latePenalty: Prisma.Decimal; // удержано за просрочку
    specialistNet: Prisma.Decimal; // выплата исполнителю
}

/** Журнал денег и эскроу. Реальные деньги проходят через PaymentGateway */
@Injectable()
export class PaymentsService {
    constructor(
        private prisma: PrismaService,
        private gateway: PaymentGateway,
    ) {}

    /** Списание с бизнеса и удержание в эскроу */
    async deposit(orderId: string) {
        const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: orderId },
            select: { price: true },
        });
        if (!order.price)
            throw new BadRequestException('У заказа не определена цена');

        const res = await this.gateway.charge(orderId, Number(order.price));
        if (!res.paid)
            throw new BadRequestException(
                'Оплата не прошла. Попробуйте ещё раз',
            );

        await this.prisma.$transaction([
            this.prisma.escrow.upsert({
                where: { orderId },
                create: {
                    orderId,
                    amount: order.price,
                    status: 'HELD',
                    heldAt: new Date(),
                },
                update: {
                    amount: order.price,
                    status: 'HELD',
                    heldAt: new Date(),
                },
            }),
            this.prisma.transaction.create({
                data: {
                    orderId,
                    type: 'DEPOSIT',
                    amount: order.price,
                    note: `Оплата ${res.paymentId}`,
                },
            }),
        ]);
    }

    escrowHeld(orderId: string) {
        return this.prisma.escrow
            .findUnique({ where: { orderId } })
            .then((e) => e?.status === 'HELD');
    }

    /**
     * Размер выплаты с учётом удержания за просрочку (процент от доли исполнителя).
     * Доля исполнителя фиксируется в заказе; всё остальное (комиссия и надбавка за обучение) остаётся платформе.
     */
    breakdown(
        price: Prisma.Decimal.Value,
        specialistAmount: Prisma.Decimal.Value,
        latePercent: number,
    ): PayoutBreakdown {
        const gross = D(price);
        const specialistBase = rub(specialistAmount);
        const commission = gross.minus(specialistBase);
        const latePenalty = rub(specialistBase.mul(latePercent).div(100));
        return {
            gross,
            commission,
            specialistBase,
            latePenalty,
            specialistNet: specialistBase.minus(latePenalty),
        };
    }

    /** Выплата исполнителю: деньги из эскроу, штраф за просрочку уходит бизнесу */
    async release(tx: Tx, orderId: string, b: PayoutBreakdown) {
        await tx.escrow.update({
            where: { orderId },
            data: { status: 'RELEASED', releasedAt: new Date() },
        });
        await tx.transaction.create({
            data: {
                orderId,
                type: 'PAYOUT',
                amount: b.specialistNet,
                note: 'Выплата исполнителю',
            },
        });
        await tx.transaction.create({
            data: {
                orderId,
                type: 'COMMISSION',
                amount: b.commission,
                note: 'Комиссия платформы',
            },
        });
        if (b.latePenalty.gt(0)) {
            await tx.transaction.create({
                data: {
                    orderId,
                    type: 'PENALTY',
                    amount: b.latePenalty,
                    note: 'Удержание с исполнителя за просрочку, компенсация бизнесу',
                },
            });
            await tx.transaction.create({
                data: {
                    orderId,
                    type: 'COMPENSATION',
                    amount: b.latePenalty,
                    note: 'Компенсация бизнесу за просрочку исполнителя',
                },
            });
        }
    }

    /** Компенсация бизнесу из комиссии платформы */
    async compensate(
        tx: Tx,
        orderId: string,
        amount: Prisma.Decimal.Value,
        note: string,
    ) {
        const value = rub(amount);
        if (value.lte(0)) return value;
        await tx.transaction.create({
            data: { orderId, type: 'COMPENSATION', amount: value, note },
        });
        return value;
    }

    /** Возврат бизнесу всей суммы из эскроу */
    async refund(tx: Tx, orderId: string, note: string) {
        const escrow = await tx.escrow.findUnique({ where: { orderId } });
        if (!escrow || escrow.status !== 'HELD') return;
        await tx.escrow.update({
            where: { orderId },
            data: { status: 'REFUNDED', releasedAt: new Date() },
        });
        await tx.transaction.create({
            data: { orderId, type: 'REFUND', amount: escrow.amount, note },
        });
    }
}

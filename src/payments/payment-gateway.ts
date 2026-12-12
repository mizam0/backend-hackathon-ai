import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export interface ChargeResult {
    paymentId: string;
    paid: boolean;
}

/** Абстракция платёжного шлюза: позже заменяется на ЮKassa и т.п. */
export abstract class PaymentGateway {
    abstract charge(orderId: string, amount: number): Promise<ChargeResult>;
}

/** Эмуляция: оплата проходит сразу */
@Injectable()
export class FakeGateway extends PaymentGateway {
    private readonly log = new Logger(FakeGateway.name);

    async charge(orderId: string, amount: number): Promise<ChargeResult> {
        this.log.log(`[Payments] оплата заказа ${orderId} на ${amount} ₽`);
        return { paymentId: `fake_${randomUUID()}`, paid: true };
    }
}

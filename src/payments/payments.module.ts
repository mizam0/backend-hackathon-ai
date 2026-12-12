import { Module } from '@nestjs/common';
import { FakeGateway, PaymentGateway } from './payment-gateway';
import { PaymentsService } from './payments.service';

@Module({
    providers: [
        { provide: PaymentGateway, useClass: FakeGateway },
        PaymentsService,
    ],
    exports: [PaymentsService],
})
export class PaymentsModule {}

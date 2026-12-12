import { Module } from '@nestjs/common';
import { AntivirusModule } from '../antivirus/antivirus.module';
import { AssignmentsModule } from '../assignments/assignments.module';
import { DisciplineModule } from '../discipline/discipline.module';
import { PaymentsModule } from '../payments/payments.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { DeliveriesController } from './deliveries.controller';
import { DeliveriesProcessor } from './deliveries.processor';
import { DeliveriesService } from './deliveries.service';
import { DeliveryChecker } from './delivery-checker.service';

@Module({
    imports: [
        AntivirusModule,
        AssignmentsModule,
        DisciplineModule,
        PaymentsModule,
        WorkflowModule,
    ],
    controllers: [DeliveriesController],
    providers: [DeliveriesService, DeliveryChecker, DeliveriesProcessor],
    exports: [DeliveriesService],
})
export class DeliveriesModule {}

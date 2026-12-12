import { Module } from '@nestjs/common';
import { AssignmentsModule } from '../assignments/assignments.module';
import { DeliveriesModule } from '../deliveries/deliveries.module';
import { DisciplineModule } from '../discipline/discipline.module';
import { VerificationModule } from '../verification/verification.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
    imports: [
        AssignmentsModule,
        DeliveriesModule,
        DisciplineModule,
        VerificationModule,
    ],
    controllers: [AdminController],
    providers: [AdminService],
})
export class AdminModule {}

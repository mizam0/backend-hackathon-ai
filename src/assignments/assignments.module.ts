import { Module } from '@nestjs/common';
import { DisciplineModule } from '../discipline/discipline.module';
import { MatchingModule } from '../matching/matching.module';
import { PaymentsModule } from '../payments/payments.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';

@Module({
    imports: [MatchingModule, DisciplineModule, WorkflowModule, PaymentsModule],
    controllers: [AssignmentsController],
    providers: [AssignmentsService],
    exports: [AssignmentsService],
})
export class AssignmentsModule {}

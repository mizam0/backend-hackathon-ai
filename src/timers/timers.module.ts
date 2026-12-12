import { Module } from '@nestjs/common';
import { AssignmentsModule } from '../assignments/assignments.module';
import { DisciplineModule } from '../discipline/discipline.module';
import { OrdersModule } from '../orders/orders.module';
import { DeadlinesService } from './deadlines.service';
import { MatchingProcessor, TimersProcessor } from './timers.processor';

@Module({
    imports: [AssignmentsModule, OrdersModule, DisciplineModule],
    providers: [DeadlinesService, TimersProcessor, MatchingProcessor],
})
export class TimersModule {}

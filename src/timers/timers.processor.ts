import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { AssignmentsService } from '../assignments/assignments.service';
import { OrdersService } from '../orders/orders.service';
import { MatchJob, QUEUES, TimerJob } from '../queue/queue.constants';
import { DeadlinesService } from './deadlines.service';

/** Отложенные задачи: 24 ч на ответ, оплата, дедлайны */
@Processor(QUEUES.timers, { concurrency: 5 })
export class TimersProcessor extends WorkerHost {
    constructor(
        private assignments: AssignmentsService,
        private orders: OrdersService,
        private deadlines: DeadlinesService,
    ) {
        super();
    }

    async process(job: Job<TimerJob>) {
        const data = job.data;
        switch (data.kind) {
            case 'assignment-expire':
                return this.assignments.onExpire(data.assignmentId);
            case 'assignment-remind':
                return this.assignments.onRemind(data.assignmentId);
            case 'payment-due':
                return this.orders.onPaymentDue(data.orderId);
            case 'payment-grace':
                return this.orders.onPaymentGrace(data.orderId);
            case 'confirm-expire':
                return this.orders.onConfirmExpire(data.orderId);
            case 'deadline-warn':
                return this.deadlines.onWarn(data.orderId);
            case 'deadline-passed':
                return this.deadlines.onPassed(data.orderId);
            case 'escalate-overdue':
                return this.deadlines.onEscalate(data.orderId);
        }
    }
}

/** Подбор исполнителя в фоне */
@Processor(QUEUES.matching, { concurrency: 3 })
export class MatchingProcessor extends WorkerHost {
    constructor(private assignments: AssignmentsService) {
        super();
    }

    async process(job: Job<MatchJob>) {
        await this.assignments.offerNext(job.data.orderId);
    }
}

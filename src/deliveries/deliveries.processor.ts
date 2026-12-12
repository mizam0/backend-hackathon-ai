import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { QUEUES, ScanJob } from '../queue/queue.constants';
import { DeliveryChecker } from './delivery-checker.service';

@Processor(QUEUES.scan, { concurrency: 2 })
export class DeliveriesProcessor extends WorkerHost {
    constructor(private checker: DeliveryChecker) {
        super();
    }

    async process(job: Job<ScanJob>) {
        await this.checker.run(job.data.deliveryId);
    }
}

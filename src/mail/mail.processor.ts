import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { MailJob, QUEUES } from '../queue/queue.constants';
import { MailService } from './mail.service';

@Processor(QUEUES.mail, { concurrency: 5 })
export class MailProcessor extends WorkerHost {
    constructor(private mail: MailService) {
        super();
    }

    async process(job: Job<MailJob>) {
        await this.mail.deliver(job.data);
    }
}

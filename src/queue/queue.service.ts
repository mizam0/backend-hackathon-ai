import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
    MailJob,
    MatchJob,
    QUEUES,
    ScanJob,
    TimerJob,
} from './queue.constants';

const timerId = (job: TimerJob) =>
    `${job.kind}__${'assignmentId' in job ? job.assignmentId : job.orderId}`;

@Injectable()
export class QueueService {
    constructor(
        @InjectQueue(QUEUES.mail) private mail: Queue<MailJob>,
        @InjectQueue(QUEUES.timers) private timers: Queue<TimerJob>,
        @InjectQueue(QUEUES.scan) private scan: Queue<ScanJob>,
        @InjectQueue(QUEUES.matching) private matching: Queue<MatchJob>,
    ) {}

    sendMail(job: MailJob) {
        return this.mail.add('mail', job);
    }

    /** Отложенная задача; предыдущая с тем же id заменяется */
    async schedule(job: TimerJob, delayMs: number) {
        await this.cancel(job);
        return this.timers.add(job.kind, job, {
            jobId: timerId(job),
            delay: Math.max(0, delayMs),
        });
    }

    async cancel(job: TimerJob) {
        const found = await this.timers.getJob(timerId(job));
        if (found) await found.remove().catch(() => undefined);
    }

    scanDelivery(deliveryId: string) {
        return this.scan.add('scan', { deliveryId }, { jobId: deliveryId });
    }

    match(orderId: string, delayMs = 0) {
        return this.matching.add(
            'match',
            { orderId },
            { delay: delayMs, jobId: `${orderId}__${Date.now()}` },
        );
    }
}

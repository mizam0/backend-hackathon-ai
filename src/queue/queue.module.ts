import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { QUEUES } from './queue.constants';
import { QueueService } from './queue.service';

@Global()
@Module({
    imports: [
        BullModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (c: ConfigService) => {
                const url = new URL(c.getOrThrow<string>('REDIS_URL'));
                return {
                    connection: {
                        host: url.hostname,
                        port: Number(url.port || 6379),
                        password: url.password || undefined,
                    },
                    defaultJobOptions: {
                        attempts: 3,
                        backoff: { type: 'exponential', delay: 5000 },
                        removeOnComplete: 1000,
                        removeOnFail: 5000,
                    },
                };
            },
        }),
        BullModule.registerQueue(
            { name: QUEUES.mail },
            { name: QUEUES.timers },
            { name: QUEUES.scan },
            { name: QUEUES.matching },
        ),
    ],
    providers: [QueueService],
    exports: [QueueService, BullModule],
})
export class QueueModule {}

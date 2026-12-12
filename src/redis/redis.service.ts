import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
    constructor(c: ConfigService) {
        super(c.getOrThrow<string>('REDIS_URL'), {
            maxRetriesPerRequest: null,
        });
    }

    async onModuleDestroy() {
        await this.quit();
    }

    async setJson(key: string, value: unknown, ttlSeconds: number) {
        await this.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    }

    async getJson<T>(key: string): Promise<T | null> {
        const raw = await this.get(key);
        return raw ? (JSON.parse(raw) as T) : null;
    }
}

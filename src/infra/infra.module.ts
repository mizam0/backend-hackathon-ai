import { Global, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Redis } from 'ioredis';
import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService extends PrismaClient {
    constructor(c: ConfigService) {
        super({
            adapter: new PrismaPg({
                connectionString: c.getOrThrow<string>('DATABASE_URL'),
            }),
        });
    }
}

@Injectable()
export class RedisService extends Redis {
    constructor(c: ConfigService) {
        super(c.getOrThrow<string>('REDIS_URL'));
    }
}

@Global()
@Module({
    providers: [PrismaService, RedisService],
    exports: [PrismaService, RedisService],
})
export class InfraModule {}

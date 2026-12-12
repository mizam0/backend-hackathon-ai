import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { RedisService } from '../redis/redis.service';
import type { AuthPayload } from './auth.types';

const FULL_TTL = 7 * 24 * 3600;
const SHORT_TTL = 2 * 3600;
const rkey = (token: string) =>
    `refresh:${createHash('sha256').update(token).digest('hex')}`;

/** Выдача и ротация сессий (access в JWT-cookie, refresh в Redis) */
@Injectable()
export class SessionService {
    constructor(
        private jwt: JwtService,
        private redis: RedisService,
    ) {}

    async start(payload: AuthPayload, res: Response) {
        const refresh = randomBytes(32).toString('hex');
        const ttl =
            payload.verified || payload.kind === 'admin' ? FULL_TTL : SHORT_TTL;
        await this.redis.set(rkey(refresh), JSON.stringify(payload), 'EX', ttl);

        const base = {
            httpOnly: true,
            sameSite: 'lax' as const,
            secure: process.env.COOKIE_SECURE === 'true',
        };
        res.cookie('token', await this.jwt.signAsync({ ...payload }), {
            ...base,
            maxAge: 15 * 60 * 1000,
        });
        res.cookie('refresh', refresh, {
            ...base,
            path: '/api/auth',
            maxAge: ttl * 1000,
        });
    }

    async refresh(req: Request, res: Response) {
        const token = req.cookies?.refresh;
        const raw = token ? await this.redis.getdel(rkey(String(token))) : null;
        if (!raw)
            throw new UnauthorizedException('Сессия истекла, войдите заново');
        await this.start(JSON.parse(raw) as AuthPayload, res);
    }

    async end(req: Request, res: Response) {
        if (req.cookies?.refresh)
            await this.redis.del(rkey(String(req.cookies.refresh)));
        res.clearCookie('token');
        res.clearCookie('refresh', { path: '/api/auth' });
    }
}

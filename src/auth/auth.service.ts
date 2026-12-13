import {
    BadRequestException,
    HttpException,
    HttpStatus,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { createHash, randomInt } from 'node:crypto';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type { AuthPayload } from './auth.types';
import {
    AdminLoginDto,
    PasswordLoginDto,
    QuickStartDto,
    VerifyCodeDto,
} from './auth.dto';
import { SessionService } from './session.service';

const CODE_TTL = 10 * 60;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN = 60;

const hash = (v: string) => createHash('sha256').update(v).digest('hex');

@Injectable()
export class AuthService {
    constructor(
        private prisma: PrismaService,
        private redis: RedisService,
        private mail: MailService,
        private sessions: SessionService,
    ) {}

    /** Тихая регистрация: создаём профиль по email и выдаём короткую сессию */
    async quickStart(dto: QuickStartDto, res: Response) {
        const existing = await this.prisma.user.findUnique({
            where: { email: dto.email },
        });

        if (
            existing &&
            (existing.emailVerified || existing.role !== dto.role)
        ) {
            // Чужой подтверждённый аккаунт не отдаём — просим код из почты
            await this.sendCode(dto.email, 'login');
            return { needCode: true };
        }

        const user =
            existing ??
            (await this.prisma.user.create({
                data: {
                    email: dto.email,
                    role: dto.role,
                    ...(dto.role === 'BUSINESS'
                        ? { businessProfile: { create: {} } }
                        : { specialistProfile: { create: {} } }),
                },
            }));

        await this.sessions.start(this.payload(user, false), res);
        return { needCode: false, role: user.role };
    }

    /** Запрос кода входа/подтверждения. Ответ не раскрывает, есть ли такой email */
    async requestCode(email: string) {
        const user = await this.prisma.user.findUnique({ where: { email } });
        if (user)
            await this.sendCode(email, user.emailVerified ? 'login' : 'verify');
        return { ok: true };
    }

    async verifyCode(dto: VerifyCodeDto, res: Response) {
        await this.checkCode(dto.email, dto.code);
        const user = await this.prisma.user.findUnique({
            where: { email: dto.email },
        });
        if (!user) throw new UnauthorizedException('Неверный код');
        const updated = user.emailVerified
            ? user
            : await this.prisma.user.update({
                  where: { id: user.id },
                  data: { emailVerified: true },
              });
        await this.sessions.start(this.payload(updated, true), res);
        return { ok: true, role: updated.role };
    }

    async loginPassword(dto: PasswordLoginDto, res: Response) {
        const user = await this.prisma.user.findUnique({
            where: { email: dto.email },
        });
        const ok =
            user?.passwordHash &&
            user.emailVerified &&
            (await bcrypt.compare(dto.password, user.passwordHash));
        if (!user || !ok)
            throw new UnauthorizedException('Неверный email или пароль');
        await this.sessions.start(this.payload(user, true), res);
        return { ok: true, role: user.role };
    }

    /** Первый пароль задаётся сразу, смена требует текущий пароль */
    async setPassword(
        userId: string,
        password: string,
        currentPassword?: string,
    ) {
        const user = await this.prisma.user.findUniqueOrThrow({
            where: { id: userId },
            select: { passwordHash: true },
        });
        if (
            user.passwordHash &&
            !(
                currentPassword &&
                (await bcrypt.compare(currentPassword, user.passwordHash))
            )
        ) {
            throw new BadRequestException('Неверный текущий пароль');
        }
        await this.prisma.user.update({
            where: { id: userId },
            data: { passwordHash: await bcrypt.hash(password, 10) },
        });
        return { ok: true };
    }

    async adminLogin(dto: AdminLoginDto, res: Response) {
        const admin = await this.prisma.admin.findUnique({
            where: { login: dto.login },
        });
        if (!admin || !(await bcrypt.compare(dto.password, admin.passwordHash)))
            throw new UnauthorizedException('Неверный логин или пароль');
        await this.sessions.start(
            { sub: admin.id, kind: 'admin', verified: true },
            res,
        );
        return { ok: true };
    }

    refresh(req: Request, res: Response) {
        return this.sessions.refresh(req, res).then(() => ({ ok: true }));
    }

    async logout(req: Request, res: Response) {
        await this.sessions.end(req, res);
        return { ok: true };
    }

    async me(auth: AuthPayload) {
        if (auth.kind === 'admin') {
            const a = await this.prisma.admin.findUniqueOrThrow({
                where: { id: auth.sub },
                select: { id: true, login: true },
            });
            return { ...a, role: 'ADMIN' as const };
        }
        const { passwordHash, ...u } = await this.prisma.user.findUniqueOrThrow(
            {
                where: { id: auth.sub },
            },
        );
        return { ...u, hasPassword: !!passwordHash, verified: auth.verified };
    }

    private payload(
        user: { id: string; role: AuthPayload['role']; emailVerified: boolean },
        verified: boolean,
    ): AuthPayload {
        return { sub: user.id, kind: 'user', role: user.role, verified };
    }

    private async sendCode(email: string, kind: 'login' | 'verify') {
        const cdKey = `code:cd:${email}`;
        if (await this.redis.get(cdKey)) {
            throw new HttpException(
                'Код уже отправлен, подождите минуту перед повторным запросом',
                HttpStatus.TOO_MANY_REQUESTS,
            );
        }
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        await this.redis.set(
            `code:${email}`,
            JSON.stringify({ h: hash(code), a: 0 }),
            'EX',
            CODE_TTL,
        );
        await this.redis.set(cdKey, '1', 'EX', RESEND_COOLDOWN);
        const m =
            kind === 'login' ? mails.loginCode(code) : mails.verifyEmail(code);
        await this.mail.sendNow(email, m.subject, m.title, m.body);
    }

    private async checkCode(email: string, code: string) {
        const key = `code:${email}`;
        const raw = await this.redis.get(key);
        if (!raw) throw new BadRequestException('Код истёк, запросите новый');
        const data = JSON.parse(raw) as { h: string; a: number };
        if (data.a >= MAX_ATTEMPTS) {
            await this.redis.del(key);
            throw new BadRequestException(
                'Слишком много попыток, запросите новый код',
            );
        }
        if (data.h !== hash(code)) {
            await this.redis.set(
                key,
                JSON.stringify({ ...data, a: data.a + 1 }),
                'KEEPTTL',
            );
            throw new BadRequestException('Неверный код');
        }
        await this.redis.del(key);
    }
}

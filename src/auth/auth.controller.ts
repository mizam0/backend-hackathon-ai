import {
    Body,
    ConflictException,
    Controller,
    HttpCode,
    Post,
    Req,
    Res,
    UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import type { Role } from '../generated/prisma/client';
import { PrismaService, RedisService } from '../infra/infra.module';

const TTL = 7 * 24 * 3600; // seconds
const key = (token: string) =>
    `refresh:${createHash('sha256').update(token).digest('hex')}`;

class LoginDto {
    @Transform(({ value }) => String(value).trim().toLowerCase())
    @IsEmail()
    email!: string;
    @IsString() @MinLength(8) @MaxLength(72) password!: string;
}
class RegisterDto extends LoginDto {
    @IsString() @MinLength(1) @MaxLength(100) name!: string;
    @IsIn(['business', 'specialist']) role!: Role;
}

@Controller('auth')
export class AuthController {
    constructor(
        private prisma: PrismaService,
        private redis: RedisService,
        private jwt: JwtService,
    ) {}

    @Post('register')
    async register(
        @Body() { password, ...dto }: RegisterDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        if (await this.prisma.user.findUnique({ where: { email: dto.email } }))
            throw new ConflictException('Email уже занят');
        const user = await this.prisma.user.create({
            data: { ...dto, passwordHash: await bcrypt.hash(password, 10) },
        });
        return this.signIn(user.id, res);
    }

    @Post('login')
    @HttpCode(200)
    async login(
        @Body() dto: LoginDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        const user = await this.prisma.user.findUnique({
            where: { email: dto.email },
        });
        if (!user || !(await bcrypt.compare(dto.password, user.passwordHash)))
            throw new UnauthorizedException('Неверный email или пароль');
        return this.signIn(user.id, res);
    }

    @Post('refresh')
    @HttpCode(200)
    async refresh(
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ) {
        const token: string | undefined = String(req.cookies?.refresh);
        // GETDEL: each refresh token works only once (rotation)
        const userId = token ? await this.redis.getdel(key(token)) : null;
        if (!userId) throw new UnauthorizedException();
        return this.signIn(userId, res);
    }

    @Post('logout')
    @HttpCode(200)
    async logout(
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ) {
        if (req.cookies?.refresh)
            await this.redis.del(key(String(req.cookies.refresh)));
        res.clearCookie('token');
        res.clearCookie('refresh', { path: '/api/auth' });
        return { ok: true };
    }

    private async signIn(sub: string, res: Response) {
        const refresh = randomBytes(32).toString('hex');
        await this.redis.set(key(refresh), sub, 'EX', TTL);
        const cookie = {
            httpOnly: true,
            sameSite: 'lax' as const,
            secure: process.env.COOKIE_SECURE === 'true',
        };
        res.cookie('token', await this.jwt.signAsync({ sub }), {
            ...cookie,
            maxAge: 15 * 60 * 1000,
        });
        res.cookie('refresh', refresh, {
            ...cookie,
            path: '/api/auth',
            maxAge: TTL * 1000,
        });
        return { ok: true };
    }
}

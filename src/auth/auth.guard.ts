import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ROLES_KEY, SHORT_KEY } from './auth.decorators';
import type { AllowedRole, AuthPayload, AuthRequest } from './auth.types';

@Injectable()
export class AuthGuard implements CanActivate {
    constructor(
        private jwt: JwtService,
        private reflector: Reflector,
    ) {}

    async canActivate(ctx: ExecutionContext) {
        const req = ctx.switchToHttp().getRequest<AuthRequest>();
        const header = req.headers.authorization;
        const token =
            req.cookies?.token ??
            (header?.startsWith('Bearer ') ? header.slice(7) : undefined);

        let payload: AuthPayload;
        try {
            payload = await this.jwt.verifyAsync<AuthPayload>(token);
        } catch {
            throw new UnauthorizedException('Требуется авторизация');
        }
        req.auth = payload;

        const roles = this.reflector.getAllAndOverride<AllowedRole[]>(
            ROLES_KEY,
            [ctx.getHandler(), ctx.getClass()],
        );
        const allowShort = this.reflector.getAllAndOverride<boolean>(
            SHORT_KEY,
            [ctx.getHandler(), ctx.getClass()],
        );

        const actual: AllowedRole | undefined =
            payload.kind === 'admin' ? 'ADMIN' : payload.role;
        if (roles?.length && (!actual || !roles.includes(actual))) {
            throw new ForbiddenException('Недостаточно прав');
        }
        if (payload.kind === 'user' && !payload.verified && !allowShort) {
            throw new ForbiddenException(
                'Подтвердите почту: войдите по коду из письма',
            );
        }
        return true;
    }
}

import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

export interface AuthRequest extends Request {
    userId: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
    constructor(private jwt: JwtService) {}

    async canActivate(ctx: ExecutionContext) {
        const req = ctx.switchToHttp().getRequest<AuthRequest>();
        try {
            req.userId = (await this.jwt.verifyAsync(req.cookies?.token)).sub;
            return true;
        } catch {
            throw new UnauthorizedException();
        }
    }
}

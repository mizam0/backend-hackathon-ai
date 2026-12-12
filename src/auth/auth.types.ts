import type { Request } from 'express';
import type { Role } from '@prisma/client';

export type AuthKind = 'user' | 'admin';

export interface AuthPayload {
    sub: string;
    kind: AuthKind;
    role?: Role;
    /** Почта подтверждена. Короткая сессия = false */
    verified: boolean;
}

export interface AuthRequest extends Request {
    auth: AuthPayload;
}

export type AllowedRole = Role | 'ADMIN';

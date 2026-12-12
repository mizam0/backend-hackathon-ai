import {
    applyDecorators,
    createParamDecorator,
    ExecutionContext,
    SetMetadata,
    UseGuards,
} from '@nestjs/common';
import {
    ApiCookieAuth,
    ApiForbiddenResponse,
    ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthGuard } from './auth.guard';
import type { AllowedRole, AuthPayload, AuthRequest } from './auth.types';

export const ROLES_KEY = 'auth:roles';
export const SHORT_KEY = 'auth:allowShort';

/**
 * Защита эндпоинта.
 * @param roles допустимые роли; пусто = любой авторизованный
 * @param opts.allowShort пускать короткую сессию (после тихой регистрации)
 */
export const Auth = (
    roles: AllowedRole[] = [],
    opts: { allowShort?: boolean } = {},
) =>
    applyDecorators(
        SetMetadata(ROLES_KEY, roles),
        SetMetadata(SHORT_KEY, !!opts.allowShort),
        UseGuards(AuthGuard),
        ApiCookieAuth('token'),
        ApiUnauthorizedResponse({ description: 'Нужна авторизация' }),
        ApiForbiddenResponse({ description: 'Недостаточно прав' }),
    );

/** Текущий пользователь из JWT */
export const Me = createParamDecorator(
    (_: unknown, ctx: ExecutionContext): AuthPayload =>
        ctx.switchToHttp().getRequest<AuthRequest>().auth,
);

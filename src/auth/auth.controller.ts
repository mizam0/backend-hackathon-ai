import {
    Body,
    Controller,
    Get,
    HttpCode,
    Post,
    Req,
    Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Auth, Me } from './auth.decorators';
import {
    AdminLoginDto,
    EmailDto,
    PasswordLoginDto,
    QuickStartDto,
    SetPasswordDto,
    VerifyCodeDto,
} from './auth.dto';
import { AuthService } from './auth.service';
import type { AuthPayload } from './auth.types';

@ApiTags('Авторизация')
@Controller('auth')
export class AuthController {
    constructor(private auth: AuthService) {}

    @Post('quick-start')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({ summary: 'Тихая регистрация по email (короткая сессия)' })
    quickStart(
        @Body() dto: QuickStartDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        return this.auth.quickStart(dto, res);
    }

    @Post('code/request')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({ summary: 'Отправить код входа на почту' })
    requestCode(@Body() dto: EmailDto) {
        return this.auth.requestCode(dto.email);
    }

    @Post('code/verify')
    @HttpCode(200)
    @Throttle({ default: { limit: 10, ttl: 60_000 } })
    @ApiOperation({ summary: 'Войти / подтвердить почту по коду' })
    verifyCode(
        @Body() dto: VerifyCodeDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        return this.auth.verifyCode(dto, res);
    }

    @Post('login')
    @HttpCode(200)
    @Throttle({ default: { limit: 10, ttl: 60_000 } })
    @ApiOperation({ summary: 'Вход по паролю (если задан в профиле)' })
    login(
        @Body() dto: PasswordLoginDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        return this.auth.loginPassword(dto, res);
    }

    @Post('password')
    @HttpCode(200)
    @Auth()
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Задать пароль (если пароль уже есть, нужен currentPassword)',
    })
    setPassword(@Me() me: AuthPayload, @Body() dto: SetPasswordDto) {
        return this.auth.setPassword(me.sub, dto.password, dto.currentPassword);
    }

    @Post('admin/login')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({ summary: 'Вход администратора' })
    adminLogin(
        @Body() dto: AdminLoginDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        return this.auth.adminLogin(dto, res);
    }

    @Post('refresh')
    @HttpCode(200)
    @ApiOperation({ summary: 'Обновить сессию' })
    refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
        return this.auth.refresh(req, res);
    }

    @Post('logout')
    @HttpCode(200)
    @ApiOperation({ summary: 'Выйти' })
    logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
        return this.auth.logout(req, res);
    }

    @Get('me')
    @Auth([], { allowShort: true })
    @ApiOperation({ summary: 'Текущий аккаунт' })
    me(@Me() me: AuthPayload) {
        return this.auth.me(me);
    }
}

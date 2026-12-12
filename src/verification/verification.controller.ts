import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Auth, Me } from '../auth/auth.decorators';
import type { AuthPayload } from '../auth/auth.types';
import { SubmitVerificationDto } from './verification.dto';
import { VerificationService } from './verification.service';

@ApiTags('Верификация исполнителя')
@Controller('verification')
@Auth(['SPECIALIST'])
export class VerificationController {
    constructor(private verification: VerificationService) {}

    @Get()
    @ApiOperation({ summary: 'Статус и данные верификации' })
    mine(@Me() me: AuthPayload) {
        return this.verification.mine(me.sub);
    }

    @Post()
    @HttpCode(200)
    @Throttle({ default: { limit: 3, ttl: 60_000 } })
    @ApiOperation({
        summary:
            'Отправить данные на верификацию (самозанятые проверяются по ФНС)',
    })
    submit(@Me() me: AuthPayload, @Body() dto: SubmitVerificationDto) {
        return this.verification.submit(me.sub, dto);
    }
}

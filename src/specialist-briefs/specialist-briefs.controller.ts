import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Auth, Me } from '../auth/auth.decorators';
import type { AuthPayload } from '../auth/auth.types';
import { SubmitAnswersDto, SubmitBaseDto } from './specialist-briefs.dto';
import { SpecialistBriefsService } from './specialist-briefs.service';

// Бриф доступен по короткой сессии тихой регистрации
@ApiTags('Бриф разработчика')
@Controller('specialist-brief')
@Auth(['SPECIALIST'], { allowShort: true })
export class SpecialistBriefsController {
    constructor(private briefs: SpecialistBriefsService) {}

    @Get('questions')
    @ApiOperation({ summary: 'Базовые вопросы брифа' })
    questions() {
        return this.briefs.questions();
    }

    @Get()
    @ApiOperation({ summary: 'Мой бриф' })
    get(@Me() me: AuthPayload) {
        return this.briefs.get(me.sub);
    }

    @Post('base')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Отправить базовые ответы и навыки, получить вопросы ИИ',
    })
    submitBase(@Me() me: AuthPayload, @Body() dto: SubmitBaseDto) {
        return this.briefs.submitBase(me.sub, dto);
    }

    @Post('answers')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({ summary: 'Ответить на вопросы ИИ, получить оценку' })
    submitAnswers(@Me() me: AuthPayload, @Body() dto: SubmitAnswersDto) {
        return this.briefs.submitAnswers(me.sub, dto);
    }
}

import {
    Body,
    Controller,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Auth, Me } from '../auth/auth.decorators';
import type { AuthPayload } from '../auth/auth.types';
import { CreateBriefDto, SubmitBriefAnswersDto } from './business-briefs.dto';
import { BusinessBriefsService } from './business-briefs.service';

// Бриф доступен по короткой сессии тихой регистрации
@ApiTags('Бриф бизнеса')
@Controller('business-briefs')
@Auth(['BUSINESS'], { allowShort: true })
export class BusinessBriefsController {
    constructor(private briefs: BusinessBriefsService) {}

    @Get('questions')
    @ApiOperation({ summary: 'Базовые вопросы брифа' })
    questions() {
        return this.briefs.questions();
    }

    @Get()
    @ApiOperation({ summary: 'Мои брифы' })
    list(@Me() me: AuthPayload) {
        return this.briefs.list(me.sub);
    }

    @Get(':id')
    @ApiOperation({ summary: 'Бриф с вопросами ИИ и вариантами решений' })
    get(@Me() me: AuthPayload, @Param('id', ParseUUIDPipe) id: string) {
        return this.briefs.get(me.sub, id);
    }

    @Post()
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({ summary: 'Новый бриф: базовые ответы → вопросы ИИ' })
    create(@Me() me: AuthPayload, @Body() dto: CreateBriefDto) {
        return this.briefs.create(me.sub, dto);
    }

    @Post(':id/answers')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Ответы на вопросы ИИ и обучение → варианты решений',
    })
    submitAnswers(
        @Me() me: AuthPayload,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: SubmitBriefAnswersDto,
    ) {
        return this.briefs.submitAnswers(me.sub, id, dto);
    }
}

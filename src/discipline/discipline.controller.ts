import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, Me } from '../auth/auth.decorators';
import type { AuthPayload } from '../auth/auth.types';
import { AppealDto } from './discipline.dto';
import { DisciplineService } from './discipline.service';

@ApiTags('Дисциплина исполнителя')
@Controller('discipline')
@Auth(['SPECIALIST'])
export class DisciplineController {
    constructor(private discipline: DisciplineService) {}

    @Get()
    @ApiOperation({ summary: 'Счётчик пропусков, варны, бан, апелляции' })
    status(@Me() me: AuthPayload) {
        return this.discipline.status(me.sub);
    }

    @Post('appeal')
    @HttpCode(200)
    @ApiOperation({ summary: 'Подать апелляцию на бан' })
    appeal(@Me() me: AuthPayload, @Body() dto: AppealDto) {
        return this.discipline.appeal(me.sub, dto.text);
    }
}

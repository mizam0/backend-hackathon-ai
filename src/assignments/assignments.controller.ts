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
import { Auth, Me } from '../auth/auth.decorators';
import type { AuthPayload } from '../auth/auth.types';
import { DeclineDto, DisputeDto } from './assignments.dto';
import { AssignmentsService } from './assignments.service';

@ApiTags('Заказы исполнителя')
@Controller('assignments')
@Auth(['SPECIALIST'])
export class AssignmentsController {
    constructor(private assignments: AssignmentsService) {}

    @Get()
    @ApiOperation({ summary: 'Мои предложения и заказы' })
    list(@Me() me: AuthPayload) {
        return this.assignments.listMine(me.sub);
    }

    @Get(':id')
    @ApiOperation({ summary: 'Предложение с ТЗ и выплатой' })
    get(@Me() me: AuthPayload, @Param('id', ParseUUIDPipe) id: string) {
        return this.assignments.getMine(me.sub, id);
    }

    @Post(':id/accept')
    @HttpCode(200)
    @ApiOperation({ summary: 'Принять заказ' })
    accept(@Me() me: AuthPayload, @Param('id', ParseUUIDPipe) id: string) {
        return this.assignments.accept(me.sub, id);
    }

    @Post(':id/decline')
    @HttpCode(200)
    @ApiOperation({ summary: 'Отказаться от заказа с причиной' })
    decline(
        @Me() me: AuthPayload,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: DeclineDto,
    ) {
        return this.assignments.decline(me.sub, id, dto);
    }

    @Post(':id/dispute')
    @HttpCode(200)
    @ApiOperation({
        summary: 'Оспорить цену или срок (первые 6 часов, до принятия)',
    })
    dispute(
        @Me() me: AuthPayload,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: DisputeDto,
    ) {
        return this.assignments.dispute(me.sub, id, dto);
    }
}

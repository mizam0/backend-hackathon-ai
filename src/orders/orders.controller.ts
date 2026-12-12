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
import { ChooseSolutionDto, ConfirmTermsDto } from './orders.dto';
import { OrdersService } from './orders.service';

@ApiTags('Заказы бизнеса')
@Controller('orders')
@Auth(['BUSINESS'])
export class OrdersController {
    constructor(private orders: OrdersService) {}

    @Get()
    @ApiOperation({ summary: 'Мои заказы' })
    list(@Me() me: AuthPayload) {
        return this.orders.list(me.sub);
    }

    @Get(':id')
    @ApiOperation({
        summary:
            'Страница заказа: статус, история, сдачи, компенсация за просрочку',
    })
    get(@Me() me: AuthPayload, @Param('id', ParseUUIDPipe) id: string) {
        return this.orders.get(me.sub, id);
    }

    @Post(':id/solution')
    @HttpCode(200)
    @ApiOperation({
        summary: 'Выбрать вариант решения и запустить подбор исполнителя',
    })
    choose(
        @Me() me: AuthPayload,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ChooseSolutionDto,
    ) {
        return this.orders.chooseSolution(me.sub, id, dto.solutionId);
    }

    @Post(':id/pay')
    @HttpCode(200)
    @ApiOperation({ summary: 'Оплатить заказ (эмуляция)' })
    pay(@Me() me: AuthPayload, @Param('id', ParseUUIDPipe) id: string) {
        return this.orders.pay(me.sub, id);
    }

    @Post(':id/confirm-terms')
    @HttpCode(200)
    @ApiOperation({
        summary:
            'Подтвердить или отклонить новые условия после решения модератора',
    })
    confirm(
        @Me() me: AuthPayload,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ConfirmTermsDto,
    ) {
        return this.orders.confirmTerms(me.sub, id, dto.accept);
    }

    @Post(':id/reactivate')
    @HttpCode(200)
    @ApiOperation({
        summary: 'Активировать заново заказ, закрытый за неоплату',
    })
    reactivate(@Me() me: AuthPayload, @Param('id', ParseUUIDPipe) id: string) {
        return this.orders.reactivate(me.sub, id);
    }
}

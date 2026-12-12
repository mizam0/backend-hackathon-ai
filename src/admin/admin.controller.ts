import {
    Body,
    Controller,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
    Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResolveDisputeDto } from '../assignments/assignments.dto';
import { AssignmentsService } from '../assignments/assignments.service';
import { Auth } from '../auth/auth.decorators';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { VerificationService } from '../verification/verification.service';
import {
    AdminNoteDto,
    AssignDto,
    OrdersQueryDto,
    ReassignDto,
    ResolveAppealDto,
    ResolveRejectionDto,
    ResolveVerificationDto,
    SpecialistsQueryDto,
} from './admin.dto';
import { AdminService } from './admin.service';

@ApiTags('Админка')
@Controller('admin')
@Auth(['ADMIN'])
export class AdminController {
    constructor(
        private admin: AdminService,
        private assignments: AssignmentsService,
        private deliveries: DeliveriesService,
        private verification: VerificationService,
    ) {}

    @Get('orders')
    @ApiOperation({
        summary: 'Очередь заказов; attention=true — только требующие внимания',
    })
    orders(@Query() q: OrdersQueryDto) {
        return this.admin.orders(q);
    }

    @Get('orders/:id')
    @ApiOperation({ summary: 'Полная карточка заказа' })
    order(@Param('id', ParseUUIDPipe) id: string) {
        return this.admin.order(id);
    }

    @Get('specialists')
    @ApiOperation({
        summary:
            'Список исполнителей; assignable=true — только доступные для ручного назначения',
    })
    specialists(@Query() q: SpecialistsQueryDto) {
        return this.admin.specialists(q);
    }

    @Post('orders/:id/assign')
    @HttpCode(200)
    @ApiOperation({ summary: 'Назначить исполнителя вручную' })
    assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
        return this.admin.assign(id, dto.specialistId);
    }

    @Post('orders/:id/reassign')
    @HttpCode(200)
    @ApiOperation({
        summary:
            'Передать просроченный заказ другому исполнителю (бизнесу компенсация 10%)',
    })
    reassign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReassignDto) {
        return this.admin.reassign(id, dto.note);
    }

    @Post('orders/:id/note')
    @HttpCode(200)
    @ApiOperation({ summary: 'Заметка администратора по заказу' })
    note(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminNoteDto) {
        return this.admin.setNote(id, dto.note);
    }

    @Get('disputes')
    @ApiOperation({ summary: 'Оспаривания цены и срока' })
    disputes() {
        return this.admin.disputes();
    }

    @Post('disputes/:id/resolve')
    @HttpCode(200)
    @ApiOperation({
        summary:
            'Решение по оспариванию: изменить условия или оставить прежние',
    })
    resolveDispute(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ResolveDisputeDto,
    ) {
        return this.assignments.resolveDispute(id, dto);
    }

    @Get('rejections')
    @ApiOperation({ summary: 'Споры по приёмке работы' })
    rejections() {
        return this.admin.rejections();
    }

    @Post('rejections/:orderId/resolve')
    @HttpCode(200)
    @ApiOperation({ summary: 'Решение по спору о приёмке' })
    resolveRejection(
        @Param('orderId', ParseUUIDPipe) orderId: string,
        @Body() dto: ResolveRejectionDto,
    ) {
        return this.admin.resolveRejection(orderId, dto.justified, dto.note);
    }

    @Get('deliveries/:id/download')
    @ApiOperation({ summary: 'Временная ссылка на архив сдачи' })
    download(@Param('id', ParseUUIDPipe) id: string) {
        return this.deliveries.downloadForAdmin(id);
    }

    @Get('appeals')
    @ApiOperation({ summary: 'Апелляции на бан' })
    appeals() {
        return this.admin.appeals();
    }

    @Post('appeals/:id/resolve')
    @HttpCode(200)
    @ApiOperation({
        summary:
            'Одобрить (снять бан, обнулить варны) или отклонить (блок на 30 дней)',
    })
    resolveAppeal(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ResolveAppealDto,
    ) {
        return this.admin.resolveAppeal(id, dto.approve, dto.note);
    }

    @Get('verifications')
    @ApiOperation({ summary: 'Заявки на верификацию' })
    verifications() {
        return this.verification.pending();
    }

    @Post('verifications/:id/resolve')
    @HttpCode(200)
    @ApiOperation({ summary: 'Одобрить или отклонить верификацию' })
    resolveVerification(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ResolveVerificationDto,
    ) {
        return this.verification.resolve(id, dto.approve, dto.reason);
    }
}

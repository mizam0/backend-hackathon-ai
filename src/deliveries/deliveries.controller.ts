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
import {
    RejectWorkDto,
    SubmitDeliveryDto,
    UploadUrlDto,
} from './deliveries.dto';
import { DeliveriesService } from './deliveries.service';

@ApiTags('Сдача работы')
@Controller('deliveries')
export class DeliveriesController {
    constructor(private deliveries: DeliveriesService) {}

    @Post('upload-url')
    @HttpCode(200)
    @Auth(['SPECIALIST'])
    @ApiOperation({
        summary: 'Получить presigned-ссылку для загрузки zip напрямую в S3',
    })
    uploadUrl(@Me() me: AuthPayload, @Body() dto: UploadUrlDto) {
        return this.deliveries.uploadUrl(me.sub, dto);
    }

    @Post(':id/submit')
    @HttpCode(200)
    @Auth(['SPECIALIST'])
    @ApiOperation({
        summary: 'Архив загружен: отправить на проверки (антивирус, ИИ)',
    })
    submit(
        @Me() me: AuthPayload,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: SubmitDeliveryDto,
    ) {
        return this.deliveries.submit(me.sub, id, dto);
    }

    @Get('order/:orderId')
    @Auth(['SPECIALIST'])
    @ApiOperation({ summary: 'История сдач по моему заказу' })
    list(
        @Me() me: AuthPayload,
        @Param('orderId', ParseUUIDPipe) orderId: string,
    ) {
        return this.deliveries.listForSpecialist(me.sub, orderId);
    }

    @Get(':id/download')
    @Auth(['BUSINESS'])
    @ApiOperation({
        summary: 'Временная ссылка на скачивание принятой к проверке работы',
    })
    download(@Me() me: AuthPayload, @Param('id', ParseUUIDPipe) id: string) {
        return this.deliveries.downloadForBusiness(me.sub, id);
    }

    @Post('order/:orderId/accept')
    @HttpCode(200)
    @Auth(['BUSINESS'])
    @ApiOperation({ summary: 'Принять работу: выплата исполнителю' })
    accept(
        @Me() me: AuthPayload,
        @Param('orderId', ParseUUIDPipe) orderId: string,
    ) {
        return this.deliveries.accept(me.sub, orderId);
    }

    @Post('order/:orderId/reject')
    @HttpCode(200)
    @Auth(['BUSINESS'])
    @ApiOperation({ summary: 'Отклонить работу с обязательной причиной' })
    reject(
        @Me() me: AuthPayload,
        @Param('orderId', ParseUUIDPipe) orderId: string,
        @Body() dto: RejectWorkDto,
    ) {
        return this.deliveries.reject(me.sub, orderId, dto);
    }
}

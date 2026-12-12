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
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Auth } from '../auth/auth.decorators';
import { CompleteTrainingDto } from './training.dto';
import { TrainingService } from './training.service';

@ApiTags('Админка: обучение')
@Controller('admin/training')
@Auth(['ADMIN'])
export class TrainingController {
    constructor(private training: TrainingService) {}

    @Get()
    @ApiQuery({
        name: 'status',
        required: false,
        enum: ['PENDING', 'IN_PROGRESS', 'DONE'],
    })
    @ApiOperation({ summary: 'Заявки на обучение (по умолчанию открытые)' })
    list(@Query('status') status?: 'PENDING' | 'IN_PROGRESS' | 'DONE') {
        return this.training.list(status);
    }

    @Get(':id')
    @ApiOperation({
        summary:
            'Заявка: контакты сотрудника, ТЗ, материалы по временным ссылкам',
    })
    get(@Param('id', ParseUUIDPipe) id: string) {
        return this.training.get(id);
    }

    @Post(':id/start')
    @HttpCode(200)
    @ApiOperation({ summary: 'Взять обучение в работу' })
    start(@Param('id', ParseUUIDPipe) id: string) {
        return this.training.start(id);
    }

    @Post(':id/complete')
    @HttpCode(200)
    @ApiOperation({ summary: 'Обучение проведено, заказ завершён' })
    complete(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: CompleteTrainingDto,
    ) {
        return this.training.complete(id, dto.note);
    }
}

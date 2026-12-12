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
import { Throttle } from '@nestjs/throttler';
import { Auth, Me } from '../auth/auth.decorators';
import type { AuthPayload } from '../auth/auth.types';
import { PageDto } from '../common/common.dto';
import { CreateReviewDto, ModerateReviewDto } from './reviews.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('Отзывы')
@Controller()
export class ReviewsController {
    constructor(private reviews: ReviewsService) {}

    @Get('reviews/public')
    @Throttle({ default: { limit: 60, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Одобренные отзывы для витрины (без авторизации)',
    })
    publicList(@Query() page: PageDto) {
        return this.reviews.publicList(page);
    }

    @Post('reviews')
    @HttpCode(200)
    @Auth(['BUSINESS'])
    @ApiOperation({
        summary: 'Оставить отзыв о платформе по завершённому заказу',
    })
    create(@Me() me: AuthPayload, @Body() dto: CreateReviewDto) {
        return this.reviews.create(me.sub, dto);
    }

    @Get('admin/reviews')
    @Auth(['ADMIN'])
    @ApiQuery({ name: 'approved', required: false, type: Boolean })
    @ApiOperation({ summary: 'Все отзывы для модерации' })
    adminList(@Query('approved') approved?: string) {
        return this.reviews.adminList(
            approved === undefined ? undefined : approved === 'true',
        );
    }

    @Post('admin/reviews/:id/moderate')
    @HttpCode(200)
    @Auth(['ADMIN'])
    @ApiOperation({ summary: 'Одобрить или скрыть отзыв' })
    moderate(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ModerateReviewDto,
    ) {
        return this.reviews.moderate(id, dto.approved);
    }
}

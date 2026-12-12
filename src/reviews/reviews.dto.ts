import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsBoolean,
    IsInt,
    IsOptional,
    IsString,
    IsUUID,
    Matches,
    Max,
    MaxLength,
    Min,
    ValidateIf,
} from 'class-validator';

export class CreateReviewDto {
    @ApiProperty()
    @IsUUID(undefined, { message: 'Некорректный id заказа' })
    orderId!: string;

    @ApiProperty({ minimum: 1, maximum: 5 })
    @Type(() => Number)
    @IsInt()
    @Min(1, { message: 'Оценка от 1 до 5' })
    @Max(5, { message: 'Оценка от 1 до 5' })
    rating!: number;

    @ApiPropertyOptional()
    @IsOptional()
    @IsString()
    @MaxLength(3000)
    comment?: string;

    @ApiProperty({
        description: 'Разрешить показывать ваш контакт рядом с отзывом',
    })
    @IsBoolean()
    allowContact!: boolean;

    @ApiPropertyOptional()
    @ValidateIf((o: CreateReviewDto) => o.allowContact)
    @Matches(/^\+?\d[\d\s()-]{9,17}$/, {
        message: 'Укажите корректный телефон для связи',
    })
    contactPhone?: string;
}

export class ModerateReviewDto {
    @ApiProperty()
    @IsBoolean()
    approved!: boolean;
}

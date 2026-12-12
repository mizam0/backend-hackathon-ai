import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsIn,
    IsInt,
    IsNumber,
    IsOptional,
    IsString,
    Max,
    MaxLength,
    Min,
    MinLength,
} from 'class-validator';

export class DeclineDto {
    @ApiProperty({ description: 'Причина отказа' })
    @IsString()
    @MinLength(5, { message: 'Опишите причину отказа' })
    @MaxLength(2000)
    reason!: string;
}

export class DisputeDto {
    @ApiPropertyOptional({ description: 'Желаемая выплата исполнителю, ₽' })
    @IsOptional()
    @Type(() => Number)
    @IsNumber()
    @Min(1)
    proposedPrice?: number;

    @ApiPropertyOptional({ description: 'Желаемый срок, дней' })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(365)
    proposedDays?: number;

    @ApiProperty()
    @IsString()
    @MinLength(10, { message: 'Объясните, почему условия нужно изменить' })
    @MaxLength(3000)
    reason!: string;
}

export class ResolveDisputeDto {
    @ApiProperty({ enum: ['ADJUST', 'REJECT'] })
    @IsIn(['ADJUST', 'REJECT'])
    action!: 'ADJUST' | 'REJECT';

    @ApiPropertyOptional({
        description:
            'Итоговая выплата исполнителю, ₽ (по умолчанию — как просил исполнитель)',
    })
    @IsOptional()
    @Type(() => Number)
    @IsNumber()
    @Min(1)
    finalPrice?: number;

    @ApiPropertyOptional()
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(365)
    finalDays?: number;

    @ApiProperty()
    @IsString()
    @MinLength(3, { message: 'Напишите комментарий к решению' })
    @MaxLength(2000)
    note!: string;
}

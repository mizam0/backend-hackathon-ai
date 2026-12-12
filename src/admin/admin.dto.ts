import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
    IsBoolean,
    IsEnum,
    IsOptional,
    IsString,
    IsUUID,
    MaxLength,
    MinLength,
} from 'class-validator';
import { OrderStatus } from '@prisma/client';
import { PageDto } from '../common/common.dto';

export class OrdersQueryDto extends PageDto {
    @ApiPropertyOptional({ enum: OrderStatus })
    @IsOptional()
    @IsEnum(OrderStatus)
    status?: OrderStatus;

    @ApiPropertyOptional({
        description: 'Только заказы, требующие внимания админа',
    })
    @IsOptional()
    @Type(() => Boolean)
    @IsBoolean()
    attention?: boolean;
}

export class SpecialistsQueryDto extends PageDto {
    @ApiPropertyOptional({ description: 'Поиск по имени, email или id профиля' })
    @IsOptional()
    @IsString()
    @MaxLength(100)
    search?: string;

    @ApiPropertyOptional({
        description:
            'Только те, кому можно назначить заказ: верифицированные и не заблокированные',
    })
    @IsOptional()
    @Transform(({ value }) => value === true || value === 'true')
    @IsBoolean()
    assignable?: boolean;
}

export class ResolveAppealDto {
    @ApiProperty()
    @IsBoolean()
    approve!: boolean;

    @ApiProperty()
    @IsString()
    @MinLength(3, { message: 'Напишите комментарий' })
    @MaxLength(2000)
    note!: string;
}

export class ResolveVerificationDto {
    @ApiProperty()
    @IsBoolean()
    approve!: boolean;

    @ApiPropertyOptional({ description: 'Обязательна при отказе' })
    @IsOptional()
    @IsString()
    @MaxLength(1000)
    reason?: string;
}

export class ResolveRejectionDto {
    @ApiProperty({
        description:
            'true — замечания бизнеса обоснованы, работа возвращается на доработку; false — заказ считается выполненным',
    })
    @IsBoolean()
    justified!: boolean;

    @ApiProperty()
    @IsString()
    @MinLength(3, { message: 'Напишите комментарий' })
    @MaxLength(2000)
    note!: string;
}

export class AssignDto {
    @ApiProperty({ description: 'id профиля исполнителя' })
    @IsUUID()
    specialistId!: string;
}

export class ReassignDto {
    @ApiProperty()
    @IsString()
    @MinLength(3, { message: 'Укажите причину передачи заказа' })
    @MaxLength(2000)
    note!: string;
}

export class AdminNoteDto {
    @ApiProperty()
    @IsString()
    @MaxLength(2000)
    note!: string;
}

import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsInt,
    IsString,
    IsUUID,
    Matches,
    MaxLength,
    Min,
    MinLength,
} from 'class-validator';

export class UploadUrlDto {
    @ApiProperty()
    @IsUUID(undefined, { message: 'Некорректный id заказа' })
    orderId!: string;

    @ApiProperty({ example: 'result.zip' })
    @IsString()
    @MaxLength(200)
    @Matches(/\.zip$/i, { message: 'Принимаем только zip-архивы' })
    fileName!: string;

    @ApiProperty({ description: 'Размер файла в байтах' })
    @Type(() => Number)
    @IsInt()
    @Min(1, { message: 'Файл пустой' })
    sizeBytes!: number;
}

export class SubmitDeliveryDto {
    @ApiProperty({ description: 'Описание сдачи: что сделано и как запустить' })
    @IsString()
    @MinLength(10, { message: 'Опишите, что сделано и как этим пользоваться' })
    @MaxLength(10000)
    comment!: string;
}

export class RejectWorkDto {
    @ApiProperty({ description: 'Причина отклонения работы' })
    @IsString()
    @MinLength(10, { message: 'Опишите причину подробнее (от 10 символов)' })
    @MaxLength(5000)
    reason!: string;
}

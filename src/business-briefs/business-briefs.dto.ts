import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    ArrayMaxSize,
    IsArray,
    IsBoolean,
    IsString,
    Matches,
    MaxLength,
    MinLength,
    ValidateIf,
    ValidateNested,
} from 'class-validator';

export class CreateBriefDto {
    @ApiProperty({ description: 'Ответ на вопрос 1: боль и текущий процесс' })
    @IsString()
    @MinLength(10, { message: 'Опишите задачу подробнее' })
    @MaxLength(20000)
    pain!: string;

    @ApiProperty({ description: 'Ответ на вопрос 2: масштаб и цена проблемы' })
    @IsString()
    @MinLength(10, { message: 'Опишите масштаб подробнее' })
    @MaxLength(20000)
    scale!: string;

    @ApiProperty({
        description: 'Ответ на вопрос 3: критерий успеха и пользователи',
    })
    @IsString()
    @MinLength(10, { message: 'Опишите критерий успеха подробнее' })
    @MaxLength(20000)
    success!: string;
}

export class AiAnswerDto {
    @ApiProperty()
    @IsString()
    id!: string;

    @ApiProperty()
    @IsString()
    @MaxLength(10000)
    answer!: string;
}

export class SubmitBriefAnswersDto {
    @ApiProperty({ type: [AiAnswerDto] })
    @IsArray()
    @ArrayMaxSize(10)
    @ValidateNested({ each: true })
    @Type(() => AiAnswerDto)
    answers!: AiAnswerDto[];

    @ApiProperty({ description: 'Нужно ли обучить сотрудника после внедрения' })
    @IsBoolean({ message: 'Укажите, нужно ли обучение' })
    needTraining!: boolean;

    @ApiPropertyOptional()
    @ValidateIf((o: SubmitBriefAnswersDto) => o.needTraining)
    @IsString()
    @MinLength(2, { message: 'Укажите имя сотрудника для обучения' })
    @MaxLength(100)
    traineeName?: string;

    @ApiPropertyOptional()
    @ValidateIf((o: SubmitBriefAnswersDto) => o.needTraining)
    @Matches(/^\+?\d[\d\s()-]{9,17}$/, {
        message: 'Укажите корректный телефон сотрудника',
    })
    traineePhone?: string;
}

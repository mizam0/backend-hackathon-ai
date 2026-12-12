import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    ArrayMaxSize,
    ArrayMinSize,
    IsArray,
    IsIn,
    IsInt,
    IsOptional,
    IsString,
    IsUrl,
    IsUUID,
    Max,
    MaxLength,
    Min,
    MinLength,
    ValidateNested,
} from 'class-validator';

export class SkillLevelDto {
    @ApiProperty()
    @IsUUID(undefined, { message: 'Некорректный id навыка' })
    skillId!: string;

    @ApiProperty({
        description: '1 — начальный, 2 — средний, 3 — профессиональный',
    })
    @IsInt()
    @Min(1, { message: 'Уровень навыка от 1 до 3' })
    @Max(3, { message: 'Уровень навыка от 1 до 3' })
    level!: number;
}

export class SubmitBaseDto {
    @ApiProperty()
    @IsString()
    @MinLength(1, { message: 'Укажите имя' })
    @MaxLength(100)
    displayName!: string;

    @ApiProperty({ description: 'Контакт для связи' })
    @IsString()
    @MinLength(3, { message: 'Укажите контакт для связи' })
    @MaxLength(200)
    contact!: string;

    @ApiProperty({ enum: ['INDIVIDUAL', 'COMPANY'] })
    @IsIn(['INDIVIDUAL', 'COMPANY'])
    specialistType!: 'INDIVIDUAL' | 'COMPANY';

    @ApiProperty()
    @IsString()
    @MinLength(10, { message: 'Расскажите про опыт подробнее' })
    @MaxLength(20000)
    experience!: string;

    @ApiProperty()
    @IsString()
    @MinLength(10, { message: 'Опишите проекты подробнее' })
    @MaxLength(20000)
    projects!: string;

    @ApiPropertyOptional({ type: [String] })
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(10)
    @IsUrl({}, { each: true, message: 'Ссылка некорректна' })
    links?: string[];

    @ApiProperty({ type: [SkillLevelDto] })
    @IsArray()
    @ArrayMinSize(1, { message: 'Выберите хотя бы один навык' })
    @ArrayMaxSize(300)
    @ValidateNested({ each: true })
    @Type(() => SkillLevelDto)
    skills!: SkillLevelDto[];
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

export class SubmitAnswersDto {
    @ApiProperty({ type: [AiAnswerDto] })
    @IsArray()
    @ArrayMaxSize(10)
    @ValidateNested({ each: true })
    @Type(() => AiAnswerDto)
    answers!: AiAnswerDto[];
}

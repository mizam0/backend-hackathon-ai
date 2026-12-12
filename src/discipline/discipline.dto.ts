import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class AppealDto {
    @ApiProperty()
    @IsString()
    @MinLength(20, { message: 'Опишите ситуацию подробнее (от 20 символов)' })
    @MaxLength(5000)
    text!: string;
}

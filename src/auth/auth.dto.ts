import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
    IsEmail,
    IsIn,
    IsOptional,
    IsString,
    Length,
    MaxLength,
    MinLength,
} from 'class-validator';

const email = () =>
    Transform(({ value }) => String(value).trim().toLowerCase());

export class QuickStartDto {
    @ApiProperty({ example: 'owner@shop.ru' })
    @email()
    @IsEmail({}, { message: 'Укажите корректный email' })
    email!: string;

    @ApiProperty({ enum: ['BUSINESS', 'SPECIALIST'] })
    @IsIn(['BUSINESS', 'SPECIALIST'], {
        message: 'Роль: BUSINESS или SPECIALIST',
    })
    role!: 'BUSINESS' | 'SPECIALIST';
}

export class EmailDto {
    @ApiProperty()
    @email()
    @IsEmail({}, { message: 'Укажите корректный email' })
    email!: string;
}

export class VerifyCodeDto extends EmailDto {
    @ApiProperty({ example: '123456' })
    @IsString()
    @Length(6, 6, { message: 'Код состоит из 6 цифр' })
    code!: string;
}

export class PasswordLoginDto extends EmailDto {
    @ApiProperty()
    @IsString()
    @MinLength(8, { message: 'Пароль минимум 8 символов' })
    @MaxLength(72)
    password!: string;
}

export class SetPasswordDto {
    @ApiProperty()
    @IsString()
    @MinLength(8, { message: 'Пароль минимум 8 символов' })
    @MaxLength(72)
    password!: string;

    @ApiPropertyOptional({ description: 'Обязателен, если пароль уже задан' })
    @IsOptional()
    @IsString()
    @MaxLength(72)
    currentPassword?: string;
}

export class AdminLoginDto {
    @ApiProperty()
    @IsString()
    @MaxLength(100)
    login!: string;

    @ApiProperty()
    @IsString()
    @MaxLength(72)
    password!: string;
}

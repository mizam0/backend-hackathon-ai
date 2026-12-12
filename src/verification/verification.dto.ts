import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsIn,
    IsOptional,
    IsString,
    Matches,
    MaxLength,
    MinLength,
    ValidateIf,
} from 'class-validator';

const LEGAL_FORMS = ['SELF_EMPLOYED', 'SOLE_PROPRIETOR', 'LLC', 'JSC'] as const;
export type LegalFormValue = (typeof LEGAL_FORMS)[number];

const isOrg = (o: SubmitVerificationDto) =>
    o.legalForm === 'LLC' || o.legalForm === 'JSC';
const isNotSelf = (o: SubmitVerificationDto) => o.legalForm !== 'SELF_EMPLOYED';

export class SubmitVerificationDto {
    @ApiProperty({ enum: LEGAL_FORMS })
    @IsIn(LEGAL_FORMS, { message: 'Принимаем самозанятых, ИП, ООО и АО' })
    legalForm!: LegalFormValue;

    @ApiProperty({ description: 'ФИО или ФИО руководителя' })
    @IsString()
    @MinLength(3, { message: 'Укажите ФИО' })
    @MaxLength(200)
    fullName!: string;

    @ApiProperty({
        description: 'ИНН: 12 цифр для самозанятых и ИП, 10 для организаций',
    })
    @IsString()
    @Matches(/^(\d{10}|\d{12})$/, { message: 'ИНН: 10 или 12 цифр' })
    inn!: string;

    @ApiPropertyOptional({ description: 'ОГРНИП / ОГРН (ИП, ООО, АО)' })
    @ValidateIf(isNotSelf)
    @Matches(/^(\d{13}|\d{15})$/, { message: 'ОГРН: 13 цифр, ОГРНИП: 15 цифр' })
    ogrn?: string;

    @ApiPropertyOptional({ description: 'КПП (ООО, АО)' })
    @ValidateIf(isOrg)
    @Matches(/^\d{9}$/, { message: 'КПП: 9 цифр' })
    kpp?: string;

    @ApiPropertyOptional({ description: 'Название организации (ООО, АО)' })
    @ValidateIf(isOrg)
    @IsString()
    @MinLength(2, { message: 'Укажите название организации' })
    @MaxLength(300)
    companyName?: string;

    @ApiPropertyOptional({ description: 'Юридический адрес (ИП, ООО, АО)' })
    @ValidateIf(isNotSelf)
    @IsString()
    @MinLength(5, { message: 'Укажите адрес' })
    @MaxLength(500)
    legalAddress?: string;

    @ApiProperty({ description: 'Банк для выплат' })
    @IsString()
    @MinLength(2, { message: 'Укажите банк' })
    @MaxLength(200)
    bankName!: string;

    @ApiPropertyOptional({ description: 'БИК (ИП, ООО, АО)' })
    @ValidateIf(isNotSelf)
    @Matches(/^\d{9}$/, { message: 'БИК: 9 цифр' })
    bik?: string;

    @ApiPropertyOptional({ description: 'Расчётный счёт (ИП, ООО, АО)' })
    @ValidateIf(isNotSelf)
    @Matches(/^\d{20}$/, { message: 'Расчётный счёт: 20 цифр' })
    accountNumber?: string;

    @ApiPropertyOptional({ description: 'Корр. счёт' })
    @IsOptional()
    @Matches(/^\d{20}$/, { message: 'Корр. счёт: 20 цифр' })
    corrAccount?: string;

    @ApiPropertyOptional({
        description: 'Номер телефона для выплаты (самозанятые, СБП)',
    })
    @ValidateIf((o: SubmitVerificationDto) => o.legalForm === 'SELF_EMPLOYED')
    @Matches(/^\+?\d{10,15}$/, { message: 'Укажите телефон для выплат' })
    phoneForPayout?: string;
}

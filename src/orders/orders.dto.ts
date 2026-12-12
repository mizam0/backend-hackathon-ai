import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsUUID } from 'class-validator';

export class ChooseSolutionDto {
    @ApiProperty()
    @IsUUID(undefined, { message: 'Некорректный id решения' })
    solutionId!: string;
}

export class ConfirmTermsDto {
    @ApiProperty({
        description:
            'true — согласен с новыми условиями, false — искать другого исполнителя',
    })
    @IsBoolean({ message: 'Укажите true или false' })
    accept!: boolean;
}

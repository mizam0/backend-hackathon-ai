import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, Me } from '../auth/auth.decorators';
import type { AuthPayload } from '../auth/auth.types';
import {
    AvailabilityDto,
    UpdateBusinessProfileDto,
    UpdateUserDto,
} from './users.dto';
import { UsersService } from './users.service';

@ApiTags('Профиль')
@Controller('users')
export class UsersController {
    constructor(private users: UsersService) {}

    @Get('me')
    @Auth(['BUSINESS', 'SPECIALIST'], { allowShort: true })
    @ApiOperation({ summary: 'Мой профиль' })
    me(@Me() me: AuthPayload) {
        return this.users.me(me.sub);
    }

    @Patch('me')
    @Auth(['BUSINESS', 'SPECIALIST'], { allowShort: true })
    @ApiOperation({ summary: 'Обновить имя, телефон, описание' })
    update(@Me() me: AuthPayload, @Body() dto: UpdateUserDto) {
        return this.users.update(me.sub, dto);
    }

    @Patch('me/business')
    @Auth(['BUSINESS'], { allowShort: true })
    @ApiOperation({ summary: 'Обновить данные компании' })
    updateBusiness(
        @Me() me: AuthPayload,
        @Body() dto: UpdateBusinessProfileDto,
    ) {
        return this.users.updateBusiness(me.sub, dto);
    }

    @Put('me/availability')
    @Auth(['SPECIALIST'])
    @ApiOperation({ summary: 'Тумблер «занят / готов к работе»' })
    availability(@Me() me: AuthPayload, @Body() dto: AvailabilityDto) {
        return this.users.setAvailability(me.sub, dto);
    }

    @Get('me/coefficient')
    @Auth(['SPECIALIST'])
    @ApiOperation({ summary: 'Мой коэффициент и история его изменений' })
    coefficient(@Me() me: AuthPayload) {
        return this.users.coefficient(me.sub);
    }
}

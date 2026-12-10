import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthRequest } from '../auth/auth.guard';
import { PrismaService } from '../infra/infra.module';

class UpdateUserDto {
    @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
    @IsOptional() @IsString() @MaxLength(2000) about?: string;
}

@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
    constructor(private prisma: PrismaService) {}

    @Get('me')
    me(@Req() req: AuthRequest) {
        return this.prisma.user.findUniqueOrThrow({
            where: { id: req.userId },
            omit: { passwordHash: true },
        });
    }

    @Patch('me')
    update(@Req() req: AuthRequest, @Body() dto: UpdateUserDto) {
        return this.prisma.user.update({
            where: { id: req.userId },
            data: {
                name: dto.name || undefined,
                about: dto.about ?? undefined,
            },
            omit: { passwordHash: true },
        });
    }
}

import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
    AvailabilityDto,
    UpdateBusinessProfileDto,
    UpdateUserDto,
} from './users.dto';

@Injectable()
export class UsersService {
    constructor(private prisma: PrismaService) {}

    me(userId: string) {
        return this.prisma.user.findUniqueOrThrow({
            where: { id: userId },
            omit: { passwordHash: true, deletedAt: true },
            include: {
                businessProfile: true,
                specialistProfile: {
                    include: {
                        skills: { include: { skill: true } },
                        verification: {
                            select: {
                                status: true,
                                legalForm: true,
                                rejectReason: true,
                            },
                        },
                    },
                },
            },
        });
    }

    update(userId: string, dto: UpdateUserDto) {
        return this.prisma.user.update({
            where: { id: userId },
            data: {
                name: dto.name || undefined,
                phone: dto.phone ?? undefined,
                about: dto.about ?? undefined,
            },
            omit: { passwordHash: true, deletedAt: true },
        });
    }

    updateBusiness(userId: string, dto: UpdateBusinessProfileDto) {
        return this.prisma.businessProfile.update({
            where: { userId },
            data: {
                companyName: dto.companyName ?? undefined,
                contactInfo: dto.contactInfo ?? undefined,
            },
        });
    }

    /** Тумблер «занят / готов к работе» */
    async setAvailability(userId: string, dto: AvailabilityDto) {
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
        });
        if (dto.isAvailable && profile.isBanned) {
            throw new ForbiddenException(
                'Аккаунт заблокирован, подайте апелляцию',
            );
        }
        if (dto.isAvailable && profile.verificationStatus !== 'APPROVED') {
            throw new ForbiddenException(
                'Сначала пройдите верификацию, чтобы получать заказы',
            );
        }
        return this.prisma.specialistProfile.update({
            where: { userId },
            data: { isAvailable: dto.isAvailable },
            select: { isAvailable: true },
        });
    }

    /** Коэффициент и его история: что и на сколько изменилось после каждой работы */
    async coefficient(userId: string) {
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
            select: { id: true, coefficient: true, completedOrders: true },
        });
        const history = await this.prisma.coefficientLog.findMany({
            where: { specialistId: profile.id },
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: {
                orderId: true,
                delta: true,
                before: true,
                after: true,
                reason: true,
                createdAt: true,
            },
        });
        return {
            coefficient: profile.coefficient,
            completedOrders: profile.completedOrders,
            history,
        };
    }
}

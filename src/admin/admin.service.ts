import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { OrderStatus, Prisma } from '@prisma/client';
import { AssignmentsService } from '../assignments/assignments.service';
import { pageArgs } from '../common/common.dto';
import { rub } from '../common/money';
import { logEvent } from '../common/order-events';
import type { AppConfig } from '../config/app.config';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { DisciplineService } from '../discipline/discipline.service';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersQueryDto, SpecialistsQueryDto } from './admin.dto';

const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Статусы, в которых заказу нужен человек
const ATTENTION: OrderStatus[] = ['NEEDS_ADMIN', 'DISPUTED', 'PRICE_REVIEW'];

@Injectable()
export class AdminService {
    private readonly comp: AppConfig['compensation'];

    constructor(
        private prisma: PrismaService,
        private assignments: AssignmentsService,
        private deliveries: DeliveriesService,
        private discipline: DisciplineService,
        config: ConfigService,
    ) {
        this.comp =
            config.getOrThrow<AppConfig['compensation']>('compensation');
    }

    // Заказы

    async orders(q: OrdersQueryDto) {
        const where: Prisma.OrderWhereInput = {
            ...(q.status ? { status: q.status } : {}),
            ...(q.attention
                ? {
                      OR: [
                          { status: { in: ATTENTION } },
                          {
                              escalatedAt: { not: null },
                              status: { in: ['IN_PROGRESS', 'REVISION'] },
                          },
                      ],
                  }
                : {}),
        };
        const [items, total] = await Promise.all([
            this.prisma.order.findMany({
                where,
                orderBy: { updatedAt: 'desc' },
                ...pageArgs(q),
                select: {
                    id: true,
                    status: true,
                    title: true,
                    price: true,
                    specialistAmount: true,
                    deadlineAt: true,
                    escalatedAt: true,
                    latePenaltyPercent: true,
                    updatedAt: true,
                    adminNote: true,
                    business: {
                        select: {
                            companyName: true,
                            user: { select: { email: true } },
                        },
                    },
                    specialist: {
                        select: { id: true, displayName: true, contact: true },
                    },
                },
            }),
            this.prisma.order.count({ where }),
        ]);
        return { total, items };
    }

    async order(id: string) {
        const order = await this.prisma.order.findUnique({
            where: { id },
            include: {
                business: {
                    include: {
                        user: {
                            select: { email: true, phone: true, name: true },
                        },
                    },
                },
                specialist: {
                    include: { user: { select: { email: true, phone: true } } },
                },
                assignments: { orderBy: { createdAt: 'asc' } },
                deliveries: {
                    orderBy: { createdAt: 'desc' },
                    omit: { storageKey: true },
                },
                events: { orderBy: { createdAt: 'asc' } },
                transactions: { orderBy: { createdAt: 'asc' } },
                escrow: true,
                disputes: true,
            },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        return order;
    }

    // Исполнители: поиск для ручного назначения

    async specialists(q: SpecialistsQueryDto) {
        const search = q.search?.trim();
        const where: Prisma.SpecialistProfileWhereInput = {
            ...(q.assignable
                ? { isBanned: false, verificationStatus: 'APPROVED' }
                : {}),
            ...(search
                ? {
                      OR: [
                          {
                              displayName: {
                                  contains: search,
                                  mode: 'insensitive',
                              },
                          },
                          {
                              user: {
                                  email: { contains: search, mode: 'insensitive' },
                              },
                          },
                          ...(UUID_RE.test(search) ? [{ id: search }] : []),
                      ],
                  }
                : {}),
        };
        const [items, total] = await Promise.all([
            this.prisma.specialistProfile.findMany({
                where,
                orderBy: [{ coefficient: 'desc' }, { createdAt: 'desc' }],
                ...pageArgs(q),
                select: {
                    id: true,
                    displayName: true,
                    contact: true,
                    specialistType: true,
                    coefficient: true,
                    completedOrders: true,
                    isAvailable: true,
                    isBanned: true,
                    verificationStatus: true,
                    user: { select: { email: true } },
                    skills: {
                        orderBy: { level: 'desc' },
                        take: 6,
                        select: {
                            level: true,
                            skill: { select: { slug: true, name: true } },
                        },
                    },
                },
            }),
            this.prisma.specialistProfile.count({ where }),
        ]);
        return { total, items };
    }

    // Ручное назначение: исполнитель получает предложение как при обычном подборе
    async assign(orderId: string, specialistId: string) {
        const order = await this.prisma.order.findUnique({
            where: { id: orderId },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        if (
            !['NEEDS_ADMIN', 'SEARCHING', 'AWAITING_SPECIALIST'].includes(
                order.status,
            )
        ) {
            throw new BadRequestException(
                'Назначить исполнителя можно только на заказ в поиске',
            );
        }
        const specialist = await this.prisma.specialistProfile.findUnique({
            where: { id: specialistId },
        });
        if (!specialist) throw new NotFoundException('Исполнитель не найден');
        if (
            specialist.isBanned ||
            specialist.verificationStatus !== 'APPROVED'
        ) {
            throw new BadRequestException(
                'Исполнитель заблокирован или не прошёл верификацию',
            );
        }
        await this.assignments.closeActive(orderId, 'CANCELLED');
        await this.prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: orderId },
                data: { status: 'SEARCHING', escalatedAt: null },
            });
            await logEvent(
                tx,
                orderId,
                'ADMIN_ASSIGN',
                'Администратор назначил исполнителя вручную',
            );
        });
        await this.assignments.offerTo(
            orderId,
            specialistId,
            undefined,
            'Назначен администратором',
        );
        return { ok: true };
    }

    // Снять просроченный заказ с исполнителя: бизнесу компенсация из комиссии платформы
    async reassign(orderId: string, note: string) {
        const order = await this.prisma.order.findUnique({
            where: { id: orderId },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        if (
            !['IN_PROGRESS', 'REVISION', 'DISPUTED'].includes(order.status) ||
            !order.specialistId
        ) {
            throw new BadRequestException('У заказа нет исполнителя в работе');
        }
        if (!order.paidAt || !order.price)
            throw new BadRequestException('Заказ ещё не оплачен');

        const compensation = rub(order.price.mul(this.comp.reassignRate));
        await this.assignments.reassign(
            orderId,
            compensation.toString(),
            `Заказ передан другому исполнителю: ${note}`,
        );
        return { ok: true, compensation };
    }

    async setNote(orderId: string, note: string) {
        const res = await this.prisma.order.updateMany({
            where: { id: orderId },
            data: { adminNote: note },
        });
        if (!res.count) throw new NotFoundException('Заказ не найден');
        return { ok: true };
    }

    // Решения

    disputes() {
        return this.assignments.pendingDisputes();
    }

    // Споры по приёмке: бизнес отклонил работу повторно
    rejections() {
        return this.prisma.order.findMany({
            where: { status: 'DISPUTED' },
            orderBy: { updatedAt: 'asc' },
            select: {
                id: true,
                title: true,
                technicalSpec: true,
                businessRejectCount: true,
                deliveries: {
                    orderBy: { createdAt: 'desc' },
                    take: 3,
                    select: {
                        id: true,
                        status: true,
                        comment: true,
                        rejectReason: true,
                        aiNotes: true,
                    },
                },
            },
        });
    }

    resolveRejection(orderId: string, justified: boolean, note: string) {
        return this.deliveries.resolveRejection(orderId, justified, note);
    }

    appeals() {
        return this.prisma.appeal.findMany({
            where: { status: 'PENDING' },
            orderBy: { createdAt: 'asc' },
            include: {
                specialist: {
                    select: {
                        id: true,
                        displayName: true,
                        coefficient: true,
                        user: { select: { email: true } },
                        disciplines: {
                            orderBy: { createdAt: 'desc' },
                            take: 20,
                        },
                    },
                },
            },
        });
    }

    resolveAppeal(id: string, approve: boolean, note: string) {
        return this.discipline.resolveAppeal(id, approve, note);
    }
}

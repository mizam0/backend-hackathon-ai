import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { pageArgs, PageDto } from '../common/common.dto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateReviewDto } from './reviews.dto';

@Injectable()
export class ReviewsService {
    constructor(private prisma: PrismaService) {}

    /** Публично только одобренные; контакт виден только если автор разрешил */
    async publicList(page: PageDto) {
        const where = { approved: true };
        const [items, total] = await Promise.all([
            this.prisma.review.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                ...pageArgs(page),
                select: {
                    id: true,
                    rating: true,
                    comment: true,
                    createdAt: true,
                    allowContact: true,
                    contactPhone: true,
                    business: { select: { companyName: true } },
                },
            }),
            this.prisma.review.count({ where }),
        ]);
        return {
            total,
            items: items.map(({ allowContact, contactPhone, ...r }) => ({
                ...r,
                contactPhone: allowContact ? contactPhone : null,
            })),
        };
    }

    async create(userId: string, dto: CreateReviewDto) {
        const business = await this.prisma.businessProfile.findUniqueOrThrow({
            where: { userId },
        });
        const order = await this.prisma.order.findFirst({
            where: { id: dto.orderId, businessId: business.id },
            select: { status: true },
        });
        if (!order) throw new NotFoundException('Заказ не найден');
        if (!['COMPLETED', 'TRAINING'].includes(order.status)) {
            throw new BadRequestException(
                'Отзыв можно оставить после приёмки работы',
            );
        }
        const exists = await this.prisma.review.findUnique({
            where: { orderId: dto.orderId },
        });
        if (exists)
            throw new BadRequestException(
                'Вы уже оставили отзыв по этому заказу',
            );

        await this.prisma.review.create({
            data: {
                businessId: business.id,
                orderId: dto.orderId,
                rating: dto.rating,
                comment: dto.comment,
                allowContact: dto.allowContact,
                contactPhone: dto.allowContact ? dto.contactPhone : null,
            },
        });
        return {
            ok: true,
            message: 'Спасибо! Отзыв появится на сайте после проверки',
        };
    }

    // Админка

    adminList(approved?: boolean) {
        return this.prisma.review.findMany({
            where: approved === undefined ? {} : { approved },
            orderBy: { createdAt: 'desc' },
            take: 200,
            include: {
                business: {
                    select: {
                        companyName: true,
                        user: { select: { email: true } },
                    },
                },
            },
        });
    }

    async moderate(id: string, approved: boolean) {
        const res = await this.prisma.review.updateMany({
            where: { id },
            data: { approved },
        });
        if (!res.count) throw new NotFoundException('Отзыв не найден');
        return { ok: true };
    }
}

import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import type { TrainingStatus } from '@prisma/client';
import { logEvent } from '../common/order-events';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class TrainingService {
    constructor(
        private prisma: PrismaService,
        private storage: StorageService,
        private mail: MailService,
    ) {}

    list(status?: TrainingStatus) {
        return this.prisma.trainingRequest.findMany({
            where: status
                ? { status }
                : { status: { in: ['PENDING', 'IN_PROGRESS'] } },
            orderBy: { createdAt: 'asc' },
            include: { order: { select: { id: true, title: true } } },
        });
    }

    /** Карточка обучения: контакты сотрудника, ТЗ и материалы по временным ссылкам */
    async get(id: string) {
        const request = await this.prisma.trainingRequest.findUnique({
            where: { id },
            include: {
                order: {
                    select: {
                        id: true,
                        title: true,
                        technicalSpec: true,
                        business: {
                            select: {
                                companyName: true,
                                contactInfo: true,
                                user: {
                                    select: {
                                        email: true,
                                        phone: true,
                                        name: true,
                                    },
                                },
                            },
                        },
                        deliveries: {
                            where: { status: 'ACCEPTED' },
                            orderBy: { createdAt: 'desc' },
                            take: 1,
                            select: {
                                id: true,
                                fileName: true,
                                comment: true,
                                storageKey: true,
                            },
                        },
                    },
                },
            },
        });
        if (!request)
            throw new NotFoundException('Заявка на обучение не найдена');

        const { deliveries, ...order } = request.order;
        const materials = await Promise.all(
            deliveries.map(async (d) => ({
                fileName: d.fileName,
                comment: d.comment,
                url: await this.storage.downloadUrl(d.storageKey, 3600),
            })),
        );
        return { ...request, order: { ...order, materials } };
    }

    async start(id: string) {
        const res = await this.prisma.trainingRequest.updateMany({
            where: { id, status: 'PENDING' },
            data: { status: 'IN_PROGRESS' },
        });
        if (!res.count)
            throw new BadRequestException('Заявка не найдена или уже в работе');
        return { ok: true };
    }

    /** Обучение проведено: закрываем заказ */
    async complete(id: string, note?: string) {
        const request = await this.prisma.trainingRequest.findUnique({
            where: { id },
            include: {
                order: {
                    include: {
                        business: {
                            include: { user: { select: { email: true } } },
                        },
                    },
                },
            },
        });
        if (!request || request.status === 'DONE') {
            throw new BadRequestException('Заявка не найдена или уже закрыта');
        }
        await this.prisma.$transaction(async (tx) => {
            await tx.trainingRequest.update({
                where: { id },
                data: {
                    status: 'DONE',
                    adminNote: note,
                    completedAt: new Date(),
                },
            });
            await tx.order.update({
                where: { id: request.orderId },
                data: { status: 'COMPLETED' },
            });
            await logEvent(
                tx,
                request.orderId,
                'TRAINING_DONE',
                'Обучение сотрудника проведено, заказ завершён',
            );
        });
        await this.mail.notify(
            request.order.business.user.email,
            mails.orderCompleted(request.order.title ?? 'Заказ'),
        );
        return { ok: true };
    }
}

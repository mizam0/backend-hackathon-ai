import { Injectable, Logger } from '@nestjs/common';
import { AntivirusService } from '../antivirus/antivirus.service';
import { LlmService } from '../llm/llm.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { CHECK_SYSTEM, parseCheck } from './delivery-ai';
import { DeliveriesService } from './deliveries.service';
import { inspectZip } from './zip-inspect';

/** Конвейер проверки сдачи: антивирус, затем ИИ на соответствие ТЗ */
@Injectable()
export class DeliveryChecker {
    private readonly log = new Logger(DeliveryChecker.name);

    constructor(
        private prisma: PrismaService,
        private storage: StorageService,
        private antivirus: AntivirusService,
        private llm: LlmService,
        private deliveries: DeliveriesService,
    ) {}

    async run(deliveryId: string) {
        const delivery = await this.prisma.delivery.findUnique({
            where: { id: deliveryId },
            include: {
                order: { select: { title: true, technicalSpec: true } },
            },
        });
        if (!delivery) return;

        if (delivery.status === 'SCANNING') {
            const scan = await this.antivirus.scan(
                await this.storage.stream(delivery.storageKey),
            );
            if (!scan.clean) {
                this.log.warn(`Сдача ${deliveryId}: найден ${scan.signature}`);
                return this.deliveries.markInfected(
                    deliveryId,
                    scan.signature ?? 'unknown',
                );
            }
            await this.deliveries.markScanClean(deliveryId);
        } else if (delivery.status !== 'AI_CHECK') {
            return;
        }

        const zip = await inspectZip(
            await this.storage.stream(delivery.storageKey),
        ).catch((e) => {
            this.log.warn(
                `Сдача ${deliveryId}: не удалось прочитать архив: ${e}`,
            );
            return null;
        });
        if (!zip || zip.totalFiles === 0) {
            return this.deliveries.markAiFailed(
                deliveryId,
                'Архив повреждён, пуст или не является zip-файлом. Загрузите корректный архив с результатом работы.',
            );
        }

        const verdict = await this.llm.json({
            role: 'MODERATION',
            purpose: 'delivery.check',
            system: CHECK_SYSTEM,
            user: {
                technicalSpec: delivery.order.technicalSpec,
                deliveryDescription: delivery.comment,
                files: zip.files,
                totalFiles: zip.totalFiles,
                readme: zip.readme || null,
            },
            temperature: 0.1,
            parse: parseCheck,
        });

        if (verdict.verdict === 'PASS')
            return this.deliveries.markPassed(deliveryId, verdict.notes);
        return this.deliveries.markAiFailed(deliveryId, verdict.notes);
    }
}

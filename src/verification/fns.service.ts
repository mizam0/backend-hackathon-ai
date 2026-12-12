import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

interface FnsStatusResponse {
    status: boolean;
    message: string;
}

export type FnsResult = 'ACTIVE' | 'INACTIVE' | 'UNAVAILABLE';

@Injectable()
export class FnsService {
    private readonly logger = new Logger(FnsService.name);
    private readonly baseUrl =
        'https://statusnpd.nalog.ru:443/api/v1/tracker/taxpayer_status';

    constructor(private redis: RedisService) {}

    /**
     * ФНС ограничивает: не более 2 запросов в минуту с одного IP.
     * Лимит держим в Redis; при превышении или сбое возвращаем UNAVAILABLE,
     * тогда заявка уходит на ручную проверку модератору.
     */
    async check(inn: string): Promise<FnsResult> {
        const slot = `fns:rate:${Math.floor(Date.now() / 60_000)}`;
        const used = await this.redis.incr(slot);
        if (used === 1) await this.redis.expire(slot, 70);
        if (used > 2) return 'UNAVAILABLE';

        const requestDate = new Date().toISOString().split('T')[0];
        try {
            const res = await fetch(this.baseUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inn, requestDate }),
                signal: AbortSignal.timeout(60_000),
            });
            if (res.status === 422) {
                const error = (await res.json()) as { message?: string };
                this.logger.warn(
                    `ФНС вернула бизнес-ошибку для ИНН ${inn}: ${error.message}`,
                );
                return 'INACTIVE';
            }
            if (!res.ok) {
                this.logger.error(
                    `ФНС API вернула ${res.status} для ИНН ${inn}`,
                );
                return 'UNAVAILABLE';
            }
            const data = (await res.json()) as FnsStatusResponse;
            return data.status === true ? 'ACTIVE' : 'INACTIVE';
        } catch (err) {
            this.logger.error(
                err instanceof Error && err.name === 'TimeoutError'
                    ? `ФНС API: timeout для ИНН ${inn}`
                    : `ФНС API: ${err}`,
            );
            return 'UNAVAILABLE';
        }
    }
}

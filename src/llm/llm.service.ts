import { randomUUID } from 'node:crypto';
import {
    Injectable,
    Logger,
    ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LlmRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

interface Endpoint {
    baseUrl: string;
    /** Authorization key GigaChat (base64 client_id:secret), по нему получаем access token */
    apiKey: string;
    model: string;
}

interface CachedToken {
    token: string;
    expiresAt: number;
}

/** Обновляем токен за минуту до истечения (он живёт 30 минут) */
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const TOKEN_DEFAULT_TTL_MS = 30 * 60_000;

export interface JsonCall<T> {
    role: LlmRole;
    purpose: string;
    system: string;
    user: unknown;
    /** Валидатор ответа: бросает ошибку, если структура неверна */
    parse: (raw: unknown) => T;
    temperature?: number;
}

@Injectable()
export class LlmService {
    private readonly log = new Logger(LlmService.name);
    private readonly endpoints: Record<LlmRole, Endpoint>;
    private readonly authUrl: string;
    private readonly scope: string;
    /** Кэш access-токенов по authorization key */
    private readonly tokens = new Map<string, CachedToken>();
    /** Уже идущие запросы токена, чтобы не дублировать их при параллельных вызовах */
    private readonly pendingTokens = new Map<string, Promise<string>>();

    constructor(
        c: ConfigService,
        private prisma: PrismaService,
    ) {
        const base = c.get<string>('LLM_BASE_URL') ?? 'https://api.giga.chat';
        this.authUrl =
            c.get<string>('LLM_AUTH_URL') ??
            'https://ngw.devices.sberbank.ru:9443/api/v2/oauth';
        this.scope = c.get<string>('LLM_SCOPE') ?? 'GIGACHAT_API_PERS';
        const make = (prefix: string): Endpoint => ({
            baseUrl: c.get<string>(`${prefix}_BASE_URL`) ?? base,
            apiKey: c.get<string>(`${prefix}_API_KEY`) ?? '',
            model: c.get<string>(`${prefix}_MODEL`) ?? 'GigaChat',
        });
        this.endpoints = {
            BUSINESS: make('LLM_BUSINESS'),
            SPECIALIST: make('LLM_SPECIALIST'),
            MODERATION: make('LLM_MODERATION'),
        };
    }

    /** Запрос с ответом строго в JSON, до 3 попыток с валидацией */
    async json<T>(call: JsonCall<T>): Promise<T> {
        const ep = this.endpoints[call.role];
        if (!ep.apiKey) {
            throw new ServiceUnavailableException(
                'ИИ-сервис не настроен. Попробуйте позже.',
            );
        }
        const messages: Msg[] = [
            {
                role: 'system',
                content:
                    call.system +
                    '\n\nОтвечай ТОЛЬКО валидным JSON без пояснений и markdown.',
            },
            { role: 'user', content: JSON.stringify(call.user) },
        ];
        let lastError = '';
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const content = await this.complete(
                    ep,
                    messages,
                    call.temperature ?? 0.2,
                );
                const parsed = call.parse(extractJson(content));
                await this.audit(call, parsed, null);
                return parsed;
            } catch (e) {
                lastError = describeError(e);
                this.log.warn(
                    `LLM ${call.purpose}, попытка ${attempt}: ${lastError}`,
                );
                messages.push({
                    role: 'user',
                    content: `Предыдущий ответ невалиден (${lastError}). Верни исправленный JSON.`,
                });
            }
        }
        await this.audit(call, null, lastError);
        throw new ServiceUnavailableException(
            'ИИ не смог обработать запрос. Попробуйте ещё раз чуть позже.',
        );
    }

    /** Access-токен GigaChat: берём из кэша или получаем по authorization key */
    private async getToken(apiKey: string, force = false): Promise<string> {
        const cached = this.tokens.get(apiKey);
        if (
            !force &&
            cached &&
            cached.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()
        ) {
            return cached.token;
        }
        const pending = this.pendingTokens.get(apiKey);
        if (pending) return pending;

        const request = this.fetchToken(apiKey).finally(() =>
            this.pendingTokens.delete(apiKey),
        );
        this.pendingTokens.set(apiKey, request);
        return request;
    }

    private async fetchToken(apiKey: string): Promise<string> {
        const res = await fetch(this.authUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json',
                RqUID: randomUUID(),
                Authorization: `Basic ${normalizeAuthKey(apiKey)}`,
            },
            body: new URLSearchParams({ scope: this.scope }).toString(),
            signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) {
            const errorText = await res.text();
            this.log.error(
                `GigaChat OAuth error: HTTP ${res.status} ${res.statusText}\n${errorText}`,
            );
            throw new Error(
                `не удалось получить токен GigaChat: HTTP ${res.status}`,
            );
        }
        const data = (await res.json()) as {
            access_token?: string;
            expires_at?: number;
        };
        if (!data.access_token) {
            throw new Error('GigaChat не вернул access_token');
        }
        // в документации expires_at в секундах, по факту приходят миллисекунды
        const expiresAt = data.expires_at
            ? data.expires_at < 1e12
                ? data.expires_at * 1000
                : data.expires_at
            : Date.now() + TOKEN_DEFAULT_TTL_MS;
        this.tokens.set(apiKey, { token: data.access_token, expiresAt });
        return data.access_token;
    }

    private chatUrl(baseUrl: string) {
        const base = baseUrl.replace(/\/+$/, '');
        return /\/v\d+$/.test(base)
            ? `${base}/chat/completions`
            : `${base}/v1/chat/completions`;
    }

    private async complete(ep: Endpoint, messages: Msg[], temperature: number) {
        const send = async (token: string) =>
            fetch(this.chatUrl(ep.baseUrl), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    model: ep.model,
                    messages,
                    temperature,
                }),
                signal: AbortSignal.timeout(90_000),
            });

        let res = await send(await this.getToken(ep.apiKey));
        if (res.status === 401) {
            // токен мог быть отозван раньше срока — получаем новый и повторяем
            res = await send(await this.getToken(ep.apiKey, true));
        }
        if (!res.ok) {
            const errorText = await res.text();

            this.log.error(
                `LLM API error: HTTP ${res.status} ${res.statusText}\n${errorText}`,
            );

            throw new Error(`HTTP ${res.status}: ${errorText.slice(0, 1000)}`);
        }
        const data = (await res.json()) as {
            choices?: { message?: { content?: string } }[];
        };
        const text = data.choices?.[0]?.message?.content;
        if (!text) throw new Error('пустой ответ модели');
        return text;
    }

    private async audit<T>(
        call: JsonCall<T>,
        response: T | null,
        error: string | null,
    ) {
        await this.prisma.llmLog
            .create({
                data: {
                    role: call.role,
                    purpose: call.purpose,
                    request: call.user as object,
                    response: (response ?? undefined) as object,
                    error,
                },
            })
            .catch(() => undefined);
    }
}

/** Чистит ключ авторизации: кавычки, пробелы, префикс Basic, добивает base64-паддинг */
function normalizeAuthKey(raw: string): string {
    const key = raw
        .trim()
        .replace(/^basic\s+/i, '')
        .replace(/^["']|["']$/g, '')
        .replace(/\s+/g, '');
    return key + '='.repeat((4 - (key.length % 4)) % 4);
}

/** У сетевых ошибок fetch настоящая причина лежит в error.cause */
function describeError(e: unknown): string {
    if (!(e instanceof Error)) return String(e);
    const cause = (e as Error & { cause?: unknown }).cause;
    if (cause instanceof Error) {
        const code = (cause as Error & { code?: string }).code;
        return `${e.message} (${code ? `${code}: ` : ''}${cause.message})`;
    }
    return e.message;
}

function extractJson(text: string): unknown {
    const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
    try {
        return JSON.parse(cleaned);
    } catch {
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start < 0 || end <= start) throw new Error('ответ не JSON');
        return JSON.parse(cleaned.slice(start, end + 1));
    }
}

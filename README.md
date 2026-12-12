# 180% — бэкенд

Платформа сводит бизнес и IT-специалистов для внедрения ИИ: ИИ-брифы, подбор исполнителя, эскроу, сдача работы, обучение, админка.
NestJS 11, Prisma 7, PostgreSQL, Redis + BullMQ, S3, ClamAV.

## Запуск

```bash
cp .env.example .env      # заполнить SMTP_*, STORAGE_*, LLM_*
docker compose up --build # db, redis, clamav, backend
```

Контейнер сам выполняет `prisma migrate deploy` и сидер (навыки и админ из `ADMIN_LOGIN` / `ADMIN_PASSWORD`).
Swagger: `http://localhost:4000/api/docs`.

Локально без docker: `npm i`, `npx prisma migrate deploy`, `npm run seed`, `npm run start:dev`.
Новая миграция после правки схемы: `npm run migrate:dev -- --name <имя>`.

## Структура

- `prisma/schema/*.prisma` — схема БД, `prisma/migrations` — миграции, `prisma/seed.ts` — сидер.
- `src/config/app.config.ts` — все бизнес-константы (комиссия, таймеры, коэффициенты, штрафы). Переопределяются через `.env`.
- Инфраструктурные модули (глобальные): `prisma`, `redis`, `queue`, `mail`, `storage`, `llm`, `auth`.
- Доменные модули: `users`, `skills`, `specialist-briefs`, `business-briefs`, `verification`, `matching`, `discipline`, `assignments`, `orders`, `payments`, `deliveries`, `training`, `reviews`, `admin`, `timers`, `workflow`.

## Жизненный цикл заказа

1. Бизнес проходит бриф → ИИ даёт 2–3 решения → выбор решения создаёт условия заказа (`POST /orders/:id/solution`).
2. Подбор (`matching`): фильтр по бану, занятости, навыкам и под-отрезку коэффициента → score `0.6·x1 + 0.3·x2 + 0.1·x3` → топ-5 → ИИ выбирает одного.
3. Исполнителю 24 ч на ответ, 6 ч на оспаривание цены/срока. Молчание или отказ — следующий кандидат, максимум 5 попыток, затем `NEEDS_ADMIN`.
4. Бизнес оплачивает заказ (`POST /orders/:id/pay`, сейчас эмуляция через `FakeGateway`), 12 ч + 12 ч, затем заказ закрывается без санкций для исполнителя.
5. Сдача: presigned PUT в S3 → ClamAV → ИИ-проверка по ТЗ → приёмка бизнесом → выплата → обучение (если выбрано) → завершение.

Все отложенные события (24 ч, 6 ч, 12 ч, дедлайны) — отложенные задачи BullMQ, письма тоже идут через очередь (коды входа — сразу).

## Что нужно настроить вручную

- Ключи трёх ИИ-ролей: `LLM_BUSINESS_*`, `LLM_SPECIALIST_*`, `LLM_MODERATION_*`. Без ключа ИИ-эндпоинты отвечают 503.
- SMTP и S3: бакет и ключи.
- Для продакшена: `COOKIE_SECURE=true`, свой `JWT_SECRET`, реальный платёжный шлюз вместо `FakeGateway` (`src/payments/payment-gateway.ts`).
- По ТЗ данные бизнеса должна обрабатывать локальная нейросеть: OpenRouter используется как временное решение, адрес меняется через `LLM_*_BASE_URL`.

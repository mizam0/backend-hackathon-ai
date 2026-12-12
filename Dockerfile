FROM node:22-alpine

WORKDIR /app

# Системные зависимости
RUN apk add --no-cache \
    openssl \
    libc6-compat \
    python3 \
    make \
    g++

# Кэширование зависимостей
COPY package*.json ./
RUN npm ci

# Prisma
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npx prisma generate

# Остальной проект
COPY . .

# Режим разработки
ENV NODE_ENV=development

EXPOSE 4000

CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && npm run start:dev"]

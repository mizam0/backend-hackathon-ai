import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

async function bootstrap() {
    const app = await NestFactory.create(AppModule);
    const isProd = process.env.NODE_ENV === 'production';

    app.setGlobalPrefix('api');

    app.use(cookieParser());

    app.enableCors({
        origin: process.env.FRONTEND_URL?.split(',') ?? true,
        credentials: true,
    });

    app.useGlobalPipes(
        new ValidationPipe({ whitelist: true, transform: true }),
    );

    app.enableShutdownHooks();

    if (!isProd) {
        const doc = new DocumentBuilder()
            .setTitle('180% API')
            .setDescription('Платформа внедрения ИИ в бизнес-процессы')
            .setVersion('1.0')
            .addCookieAuth('token')
            .build();

        SwaggerModule.setup(
            'api/docs',
            app,
            SwaggerModule.createDocument(app, doc),
        );
    }

    await app.listen(process.env.PORT ?? 4000);
}
bootstrap();

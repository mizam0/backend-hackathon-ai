import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { InfraModule } from './infra/infra.module';

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        InfraModule,
        AuthModule,
    ],
})
export class AppModule {}

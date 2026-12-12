import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module';
import { AntivirusModule } from './antivirus/antivirus.module';
import { AssignmentsModule } from './assignments/assignments.module';
import { AuthModule } from './auth/auth.module';
import { BusinessBriefsModule } from './business-briefs/business-briefs.module';
import { appConfig } from './config/app.config';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { DisciplineModule } from './discipline/discipline.module';
import { LlmModule } from './llm/llm.module';
import { MailModule } from './mail/mail.module';
import { MatchingModule } from './matching/matching.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { QueueModule } from './queue/queue.module';
import { RedisModule } from './redis/redis.module';
import { ReviewsModule } from './reviews/reviews.module';
import { SkillsModule } from './skills/skills.module';
import { SpecialistBriefsModule } from './specialist-briefs/specialist-briefs.module';
import { StorageModule } from './storage/storage.module';
import { TimersModule } from './timers/timers.module';
import { TrainingModule } from './training/training.module';
import { UsersModule } from './users/users.module';
import { VerificationModule } from './verification/verification.module';
import { WorkflowModule } from './workflow/workflow.module';

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [appConfig] }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
        PrismaModule,
        RedisModule,
        QueueModule,
        MailModule,
        StorageModule,
        LlmModule,
        AntivirusModule,
        AuthModule,
        UsersModule,
        SkillsModule,
        SpecialistBriefsModule,
        VerificationModule,
        BusinessBriefsModule,
        MatchingModule,
        DisciplineModule,
        PaymentsModule,
        WorkflowModule,
        AssignmentsModule,
        OrdersModule,
        DeliveriesModule,
        TimersModule,
        TrainingModule,
        ReviewsModule,
        AdminModule,
    ],
    providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}

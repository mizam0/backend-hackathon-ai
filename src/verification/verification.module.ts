import { Module } from '@nestjs/common';
import { FnsService } from './fns.service';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';

@Module({
    controllers: [VerificationController],
    providers: [VerificationService, FnsService],
    exports: [VerificationService],
})
export class VerificationModule {}

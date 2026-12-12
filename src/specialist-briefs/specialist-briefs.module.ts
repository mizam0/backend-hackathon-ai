import { Module } from '@nestjs/common';
import { SpecialistBriefsController } from './specialist-briefs.controller';
import { SpecialistBriefsService } from './specialist-briefs.service';

@Module({
    controllers: [SpecialistBriefsController],
    providers: [SpecialistBriefsService],
})
export class SpecialistBriefsModule {}

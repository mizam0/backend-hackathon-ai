import { Module } from '@nestjs/common';
import { BusinessBriefsController } from './business-briefs.controller';
import { BusinessBriefsService } from './business-briefs.service';

@Module({
    controllers: [BusinessBriefsController],
    providers: [BusinessBriefsService],
})
export class BusinessBriefsModule {}

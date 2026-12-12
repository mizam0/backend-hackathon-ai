import { Module } from '@nestjs/common';
import { CoefficientService } from './coefficient.service';
import { DisciplineController } from './discipline.controller';
import { DisciplineService } from './discipline.service';

@Module({
    controllers: [DisciplineController],
    providers: [DisciplineService, CoefficientService],
    exports: [DisciplineService, CoefficientService],
})
export class DisciplineModule {}

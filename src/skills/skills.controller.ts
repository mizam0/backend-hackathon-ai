import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkillsService } from './skills.service';

@ApiTags('Навыки')
@Controller('skills')
export class SkillsController {
    constructor(private skills: SkillsService) {}

    @Get()
    @ApiOperation({ summary: 'Каталог навыков по категориям' })
    catalog() {
        return this.skills.catalog();
    }
}

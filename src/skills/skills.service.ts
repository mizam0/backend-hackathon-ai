import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SkillsService {
    constructor(private prisma: PrismaService) {}

    catalog() {
        return this.prisma.skillCategory.findMany({
            orderBy: { order: 'asc' },
            select: {
                id: true,
                slug: true,
                name: true,
                skills: {
                    orderBy: { name: 'asc' },
                    select: { id: true, slug: true, name: true },
                },
            },
        });
    }
}

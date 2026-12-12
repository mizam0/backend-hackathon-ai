import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { SKILL_CATALOG } from './skills.data';

const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const TRANSLIT: Record<string, string> = {
    а: 'a',
    б: 'b',
    в: 'v',
    г: 'g',
    д: 'd',
    е: 'e',
    ё: 'e',
    ж: 'zh',
    з: 'z',
    и: 'i',
    й: 'y',
    к: 'k',
    л: 'l',
    м: 'm',
    н: 'n',
    о: 'o',
    п: 'p',
    р: 'r',
    с: 's',
    т: 't',
    у: 'u',
    ф: 'f',
    х: 'h',
    ц: 'c',
    ч: 'ch',
    ш: 'sh',
    щ: 'sch',
    ъ: '',
    ы: 'y',
    ь: '',
    э: 'e',
    ю: 'yu',
    я: 'ya',
};

export const slugify = (s: string) =>
    s
        .toLowerCase()
        .replace(/c\+\+/g, 'cpp')
        .replace(/c#/g, 'csharp')
        .replace(/\.net/g, 'dotnet')
        .replace(/[а-яё]/g, (ch) => TRANSLIT[ch] ?? '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

async function seedSkills() {
    const used = new Set<string>();
    let order = 0;
    for (const [slug, cat] of Object.entries(SKILL_CATALOG)) {
        const category = await prisma.skillCategory.upsert({
            where: { slug },
            update: { name: cat.name, order },
            create: { slug, name: cat.name, order },
        });
        order++;
        for (const name of cat.skills) {
            let s = slugify(name);
            if (used.has(s)) s = `${slug}-${s}`;
            used.add(s);
            await prisma.skill.upsert({
                where: { slug: s },
                update: { name, categoryId: category.id },
                create: { slug: s, name, categoryId: category.id },
            });
        }
    }
    console.log(`Навыки: ${used.size}`);
}

async function seedAdmin() {
    const login = process.env.ADMIN_LOGIN;
    const password = process.env.ADMIN_PASSWORD;
    if (!login || !password) {
        console.warn('ADMIN_LOGIN / ADMIN_PASSWORD не заданы, админ не создан');
        return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.admin.upsert({
        where: { login },
        update: { passwordHash },
        create: { login, passwordHash },
    });
    console.log(`Админ: ${login}`);
}

async function main() {
    await seedSkills();
    await seedAdmin();
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());

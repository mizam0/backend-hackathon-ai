export const CHECK_SYSTEM = `Ты — модератор платформы, который проверяет сданную работу на соответствие техническому заданию.
Тебе приходят: ТЗ, описание сдачи от исполнителя, список файлов архива и текст README (если он есть). Кода ты не видишь, поэтому оцени, насколько состав файлов и описание покрывают требования ТЗ.
Верни PASS, если по составу и описанию работа выглядит соответствующей ТЗ. Верни FAIL, если явно не хватает ключевых частей, архив пустой или состоит из посторонних файлов, README и описание не соответствуют задаче.
Если FAIL — в notes перечисли конкретные замечания, что нужно доработать. Пиши на русском.
Формат ответа: {"verdict": "PASS" | "FAIL", "notes": "..."}`;

export interface AiCheck {
    verdict: 'PASS' | 'FAIL';
    notes: string;
}

export function parseCheck(raw: unknown): AiCheck {
    const r = raw as { verdict?: unknown; notes?: unknown };
    const verdict =
        typeof r?.verdict === 'string' ? r.verdict.toUpperCase() : '';
    if (verdict !== 'PASS' && verdict !== 'FAIL')
        throw new Error('verdict должен быть PASS или FAIL');
    const notes = typeof r.notes === 'string' ? r.notes.trim() : '';
    if (verdict === 'FAIL' && !notes)
        throw new Error('для FAIL нужны замечания');
    return { verdict, notes };
}

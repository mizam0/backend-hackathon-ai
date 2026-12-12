import { clamp } from './money';

export const SEGMENTS: [number, number][] = [
    [0, 0.3],
    [0.3, 0.6],
    [0.6, 0.9],
    [0.9, 1],
];

export interface DifficultyRange {
    rangeFrom: number;
    rangeTo: number;
    subFrom: number;
    subTo: number;
}

const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Отрезок и под-отрезок (треть отрезка), в который попадает сложность 0..1 */
export function rangeFor(difficulty: number): DifficultyRange {
    const d = clamp(difficulty, 0, 1);
    const idx = Math.min(
        SEGMENTS.length - 1,
        SEGMENTS.findIndex(([, to]) => d <= to),
    );
    const [from, to] = SEGMENTS[idx < 0 ? SEGMENTS.length - 1 : idx];
    const step = (to - from) / 3;
    const sub = Math.min(2, Math.floor((d - from) / step));
    return {
        rangeFrom: from,
        rangeTo: to,
        subFrom: r4(from + sub * step),
        subTo: r4(from + (sub + 1) * step),
    };
}

/** Соседние под-отрезки по порядку, от ближайших к дальним (для расширения поиска) */
export function subRangesAround(difficulty: number): [number, number][] {
    const all: [number, number][] = SEGMENTS.flatMap(([from, to]) => {
        const step = (to - from) / 3;
        return [0, 1, 2].map((i): [number, number] => [
            r4(from + i * step),
            r4(from + (i + 1) * step),
        ]);
    });
    const d = clamp(difficulty, 0, 1);
    const center = Math.max(
        0,
        all.findIndex(([, to]) => d <= to),
    );
    return all
        .map((r, i) => ({ r, dist: Math.abs(i - center) }))
        .sort((a, b) => a.dist - b.dist)
        .map((x) => x.r);
}

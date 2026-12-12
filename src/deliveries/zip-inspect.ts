import type { Readable } from 'node:stream';
import { Parse } from 'unzipper';

const MAX_FILES = 500;
const MAX_README_BYTES = 20_000;
const README_RE = /(^|\/)readme(\.[a-z]+)?$/i;

export interface ZipSummary {
    files: string[];
    totalFiles: number;
    readme: string;
}

/** Список файлов архива и текст README без распаковки на диск */
export async function inspectZip(stream: Readable): Promise<ZipSummary> {
    const files: string[] = [];
    let totalFiles = 0;
    let readme = '';

    const parser = stream.pipe(Parse({ forceStream: true }));
    for await (const entry of parser) {
        const e = entry as {
            type: string;
            path: string;
            vars?: { uncompressedSize?: number };
            buffer: () => Promise<Buffer>;
            autodrain: () => void;
        };
        if (e.type !== 'File') {
            e.autodrain();
            continue;
        }
        totalFiles++;
        if (files.length < MAX_FILES) files.push(e.path);

        const small = (e.vars?.uncompressedSize ?? 0) <= 1_000_000;
        if (!readme && small && README_RE.test(e.path)) {
            const buf = await e.buffer();
            readme = buf.subarray(0, MAX_README_BYTES).toString('utf8');
        } else {
            e.autodrain();
        }
    }
    return { files, totalFiles, readme };
}

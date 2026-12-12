import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect } from 'node:net';
import type { Readable } from 'node:stream';

export type ScanResult = { clean: boolean; signature?: string };

/** Клиент clamd по TCP (команда INSTREAM) */
@Injectable()
export class AntivirusService {
    private readonly log = new Logger(AntivirusService.name);
    private readonly host: string;
    private readonly port: number;

    constructor(c: ConfigService) {
        this.host = c.get<string>('CLAMAV_HOST') ?? 'localhost';
        this.port = Number(c.get<string>('CLAMAV_PORT') ?? 3310);
    }

    scan(stream: Readable): Promise<ScanResult> {
        return new Promise((resolve, reject) => {
            const socket = connect(this.port, this.host);
            let reply = '';
            socket.setTimeout(10 * 60_000, () => {
                socket.destroy();
                reject(new Error('таймаут ClamAV'));
            });
            socket.on('error', reject);
            socket.on('data', (d) => (reply += d.toString()));
            socket.on('close', () => {
                const text = reply.replace(/\0/g, '').trim();
                if (text.endsWith('OK')) return resolve({ clean: true });
                const m = /stream: (.+) FOUND/.exec(text);
                if (m) return resolve({ clean: false, signature: m[1] });
                this.log.error(`Неожиданный ответ clamd: ${text}`);
                reject(new Error(`ответ clamd: ${text || 'пусто'}`));
            });
            socket.on('connect', () => {
                socket.write('zINSTREAM\0');
                stream.on('data', (chunk: Buffer) => {
                    const size = Buffer.alloc(4);
                    size.writeUInt32BE(chunk.length);
                    if (!socket.write(Buffer.concat([size, chunk]))) {
                        stream.pause();
                        socket.once('drain', () => stream.resume());
                    }
                });
                stream.on('end', () => socket.write(Buffer.alloc(4)));
                stream.on('error', (e) => {
                    socket.destroy();
                    reject(e);
                });
            });
        });
    }
}

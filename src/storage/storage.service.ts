import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';

@Injectable()
export class StorageService {
    private readonly s3: S3Client;
    private readonly bucket: string;

    constructor(c: ConfigService) {
        this.bucket = c.get<string>('STORAGE_BUCKET') ?? 'unset';
        this.s3 = new S3Client({
            endpoint: c.get<string>('STORAGE_ENDPOINT'),
            region: c.get<string>('STORAGE_REGION') ?? 'ru-central-1',
            forcePathStyle: true,
            credentials: {
                accessKeyId: c.get<string>('STORAGE_ACCESS_KEY') ?? '',
                secretAccessKey: c.get<string>('STORAGE_SECRET_KEY') ?? '',
            },
        });
    }

    /** Ссылка для прямой загрузки с фронта (PUT) */
    uploadUrl(key: string, contentType: string, ttl: number) {
        return getSignedUrl(
            this.s3,
            new PutObjectCommand({
                Bucket: this.bucket,
                Key: key,
                ContentType: contentType,
            }),
            { expiresIn: ttl },
        );
    }

    downloadUrl(key: string, ttl = 900) {
        return getSignedUrl(
            this.s3,
            new GetObjectCommand({ Bucket: this.bucket, Key: key }),
            { expiresIn: ttl },
        );
    }

    async stream(key: string): Promise<Readable> {
        const res = await this.s3.send(
            new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        );
        return res.Body as Readable;
    }

    /** Размер объекта или null, если файла нет */
    async size(key: string): Promise<number | null> {
        try {
            const res = await this.s3.send(
                new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
            );
            return res.ContentLength ?? 0;
        } catch {
            return null;
        }
    }

    async remove(key: string) {
        await this.s3.send(
            new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
        );
    }
}

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { MailJob } from '../queue/queue.constants';
import { QueueService } from '../queue/queue.service';
import { layout, type Mail } from './mail.templates';

@Injectable()
export class MailService {
    private readonly log = new Logger(MailService.name);
    private readonly transport: Transporter;
    private readonly from: string;

    constructor(
        c: ConfigService,
        private queue: QueueService,
    ) {
        this.from = c.get<string>('MAIL_FROM') ?? '180% <noreply@example.com>';
        this.transport = createTransport({
            host: c.get<string>('SMTP_HOST'),
            port: Number(c.get<string>('SMTP_PORT') ?? 587),
            secure: false,
            auth: {
                user: c.get<string>('SMTP_USER'),
                pass: c.get<string>('SMTP_PASS'),
            },
        });
    }

    /** Письмо через очередь, не тормозит запрос */
    async send(to: string, subject: string, title: string, body: string) {
        await this.queue.sendMail({
            to,
            subject,
            html: layout(title, body),
        });
    }

    /** Письмо из каталога шаблонов через очередь */
    notify(to: string, m: Mail) {
        return this.send(to, m.subject, m.title, m.body);
    }

    /** Коды входа отправляются сразу, без очереди */
    async sendNow(to: string, subject: string, title: string, body: string) {
        await this.deliver({ to, subject, html: layout(title, body) });
    }

    async deliver(job: MailJob) {
        try {
            await this.transport.sendMail({ from: this.from, ...job });
        } catch (e) {
            this.log.error(`Не удалось отправить письмо на ${job.to}: ${e}`);
            throw e;
        }
    }
}

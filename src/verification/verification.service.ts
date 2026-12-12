import { BadRequestException, Injectable } from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import { mails } from '../mail/mail.templates';
import { PrismaService } from '../prisma/prisma.service';
import { FnsService } from './fns.service';
import { SubmitVerificationDto } from './verification.dto';

@Injectable()
export class VerificationService {
    constructor(
        private prisma: PrismaService,
        private fns: FnsService,
        private mail: MailService,
    ) {}

    async mine(userId: string) {
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
            select: { verificationStatus: true, verification: true },
        });
        return profile;
    }

    pending() {
        return this.prisma.specialistVerification.findMany({
            where: { status: 'PENDING' },
            orderBy: { createdAt: 'asc' },
            include: {
                specialist: {
                    select: {
                        id: true,
                        displayName: true,
                        user: { select: { email: true } },
                    },
                },
            },
        });
    }

    /** Ручное решение модератора по заявке (ИП, ООО, АО и самозанятые при сбое ФНС) */
    async resolve(verificationId: string, approve: boolean, reason?: string) {
        const v = await this.prisma.specialistVerification.findUnique({
            where: { id: verificationId },
            include: {
                specialist: { include: { user: { select: { email: true } } } },
            },
        });
        if (!v || v.status !== 'PENDING') {
            throw new BadRequestException(
                'Заявка не найдена или уже рассмотрена',
            );
        }
        if (!approve && !reason)
            throw new BadRequestException('Укажите причину отказа');

        const status = approve ? 'APPROVED' : 'REJECTED';
        await this.prisma.$transaction([
            this.prisma.specialistVerification.update({
                where: { id: verificationId },
                data: {
                    status,
                    rejectReason: approve ? null : reason,
                    resolvedAt: new Date(),
                },
            }),
            this.prisma.specialistProfile.update({
                where: { id: v.specialistId },
                data: { verificationStatus: status },
            }),
        ]);
        const m = approve
            ? mails.verificationApproved()
            : mails.verificationRejected(reason ?? '');
        await this.mail.notify(v.specialist.user.email, m);
        return { ok: true };
    }

    /**
     * Подача данных. Самозанятый проверяется по ФНС автоматически:
     * ACTIVE — одобряем сразу, INACTIVE — отклоняем, сервис недоступен — на ручную проверку.
     */
    async submit(userId: string, dto: SubmitVerificationDto) {
        const profile = await this.prisma.specialistProfile.findUniqueOrThrow({
            where: { userId },
            include: { user: { select: { email: true } } },
        });
        if (profile.verificationStatus === 'APPROVED') {
            throw new BadRequestException('Верификация уже пройдена');
        }
        if (dto.legalForm === 'SELF_EMPLOYED' && dto.inn.length !== 12) {
            throw new BadRequestException(
                'У самозанятого ИНН состоит из 12 цифр',
            );
        }
        if (dto.legalForm === 'SOLE_PROPRIETOR' && dto.inn.length !== 12) {
            throw new BadRequestException('У ИП ИНН состоит из 12 цифр');
        }
        if (
            (dto.legalForm === 'LLC' || dto.legalForm === 'JSC') &&
            dto.inn.length !== 10
        ) {
            throw new BadRequestException(
                'У организации ИНН состоит из 10 цифр',
            );
        }

        let status: 'PENDING' | 'APPROVED' | 'REJECTED' = 'PENDING';
        let rejectReason: string | null = null;
        let fnsChecked = false;

        if (dto.legalForm === 'SELF_EMPLOYED') {
            const result = await this.fns.check(dto.inn);
            if (result === 'ACTIVE') {
                status = 'APPROVED';
                fnsChecked = true;
            } else if (result === 'INACTIVE') {
                status = 'REJECTED';
                fnsChecked = true;
                rejectReason =
                    'ФНС не подтвердила статус плательщика НПД (самозанятого) по этому ИНН';
            }
        }

        const data = {
            legalForm: dto.legalForm,
            fullName: dto.fullName,
            inn: dto.inn,
            ogrn: dto.ogrn ?? null,
            kpp: dto.kpp ?? null,
            companyName: dto.companyName ?? null,
            legalAddress: dto.legalAddress ?? null,
            bankName: dto.bankName,
            bik: dto.bik ?? null,
            accountNumber: dto.accountNumber ?? null,
            corrAccount: dto.corrAccount ?? null,
            phoneForPayout: dto.phoneForPayout ?? null,
            fnsChecked,
            status,
            rejectReason,
            resolvedAt: status === 'PENDING' ? null : new Date(),
        };

        await this.prisma.$transaction([
            this.prisma.specialistVerification.upsert({
                where: { specialistId: profile.id },
                create: { specialistId: profile.id, ...data },
                update: data,
            }),
            this.prisma.specialistProfile.update({
                where: { id: profile.id },
                data: { verificationStatus: status },
            }),
        ]);

        if (status === 'APPROVED') {
            const m = mails.verificationApproved();
            await this.mail.send(
                profile.user.email,
                m.subject,
                m.title,
                m.body,
            );
        } else if (status === 'REJECTED') {
            const m = mails.verificationRejected(rejectReason ?? '');
            await this.mail.send(
                profile.user.email,
                m.subject,
                m.title,
                m.body,
            );
        }
        return { status, rejectReason };
    }
}

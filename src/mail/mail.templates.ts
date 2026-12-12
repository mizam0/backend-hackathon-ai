const esc = (s: string) =>
    s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

export const layout = (title: string, body: string) => `<!doctype html>
<html lang="ru"><body style="margin:0;background:#f4f5f7;font-family:Arial,sans-serif;color:#1f2933">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;padding:32px">
<tr><td style="font-size:20px;font-weight:bold;color:#6d28d9">180%</td></tr>
<tr><td style="font-size:18px;font-weight:bold;padding:16px 0 8px">${esc(title)}</td></tr>
<tr><td style="font-size:15px;line-height:1.55">${body}</td></tr>
<tr><td style="font-size:12px;color:#8a94a0;padding-top:24px">Это автоматическое письмо платформы 180%. Отвечать на него не нужно.</td></tr>
</table></td></tr></table></body></html>`;

const p = (s: string) => `<p style="margin:0 0 12px">${esc(s)}</p>`;
const money = (n: number | string) => `${Number(n).toLocaleString('ru-RU')} ₽`;

export type Mail = { subject: string; title: string; body: string };

// Каталог писем: одна функция на каждое событие
export const mails = {
    loginCode: (code: string): Mail => ({
        subject: 'Код для входа в 180%',
        title: 'Ваш код для входа',
        body:
            `<p style="font-size:28px;letter-spacing:6px;font-weight:bold;margin:0 0 12px">${esc(code)}</p>` +
            p(
                'Код действует 10 минут. Если вы не запрашивали вход, просто проигнорируйте письмо.',
            ),
    }),
    verifyEmail: (code: string): Mail => ({
        subject: 'Подтверждение почты в 180%',
        title: 'Подтвердите почту',
        body:
            `<p style="font-size:28px;letter-spacing:6px;font-weight:bold;margin:0 0 12px">${esc(code)}</p>` +
            p(
                'Введите этот код, чтобы подтвердить аккаунт. Код действует 10 минут.',
            ),
    }),
    newOffer: (title: string, amount: number | string, days: number): Mail => ({
        subject: 'Новый заказ для вас',
        title: 'Вам предложен заказ',
        body:
            p(`«${title}»`) +
            p(`Вы получите: ${money(amount)}. Срок: ${days} дн.`) +
            p(
                'У вас есть 24 часа, чтобы принять заказ или отказаться. В первые 6 часов можно оспорить цену или срок.',
            ),
    }),
    offerReminder: (title: string): Mail => ({
        subject: 'Заказ ждёт вашего ответа',
        title: 'Осталось мало времени на ответ',
        body: p(
            `Заказ «${title}» ждёт ответа. Через несколько часов он уйдёт другому исполнителю, а вам засчитается пропуск.`,
        ),
    }),
    offerSkipped: (title: string): Mail => ({
        subject: 'Вы пропустили заказ',
        title: 'Заказ пропущен',
        body: p(
            `Вы не ответили на заказ «${title}» за 24 часа. Пропуск добавлен в счётчик, заказ передан другому исполнителю.`,
        ),
    }),
    specialistAccepted: (title: string): Mail => ({
        subject: 'Исполнитель принял ваш заказ',
        title: 'Исполнитель найден',
        body: p(
            `По заказу «${title}» найден исполнитель. Оплатите заказ в течение 12 часов, чтобы работа началась.`,
        ),
    }),
    paymentNeeded: (title: string, amount: number | string): Mail => ({
        subject: 'Требуется оплата заказа',
        title: 'Оплатите заказ',
        body: p(
            `Заказ «${title}». К оплате: ${money(amount)}. На оплату даётся 12 часов. Деньги хранятся на платформе до вашей приёмки работы.`,
        ),
    }),
    workResumed: (title: string): Mail => ({
        subject: 'Для вашего заказа найден новый исполнитель',
        title: 'Работа возобновлена',
        body: p(
            `По заказу «${title}» найден новый исполнитель. Заказ уже оплачен, работа началась.`,
        ),
    }),
    paymentOverdue: (title: string): Mail => ({
        subject: 'Заказ ожидает оплаты',
        title: 'Срок оплаты истёк',
        body: p(
            `По заказу «${title}» не поступила оплата. Дадим ещё 12 часов, после чего заказ будет приостановлен. Вернуться к нему можно будет в личном кабинете.`,
        ),
    }),
    orderPaused: (title: string): Mail => ({
        subject: 'Заказ приостановлен',
        title: 'Заказ приостановлен из-за отсутствия оплаты',
        body: p(
            `Заказ «${title}» закрыт без оплаты. Вы можете вернуться к нему в личном кабинете и активировать заново.`,
        ),
    }),
    paymentReceived: (title: string): Mail => ({
        subject: 'Оплата получена, можно приступать',
        title: 'Заказ оплачен',
        body: p(
            `Заказ «${title}» оплачен. Можно приступать к работе, дедлайн уже идёт.`,
        ),
    }),
    orderReleased: (title: string): Mail => ({
        subject: 'Исполнитель освобождён по заказу',
        title: 'Заказ снят с вас',
        body: p(
            `Заказ «${title}» вам больше не назначен: бизнес не оплатил его вовремя. Вы свободны для новых заказов, наказаний нет.`,
        ),
    }),
    disputeCreated: (title: string): Mail => ({
        subject: 'Оспаривание получено',
        title: 'Оспаривание передано модератору',
        body: p(
            `Ваше оспаривание по заказу «${title}» передано модератору. Мы сообщим о решении.`,
        ),
    }),
    disputeAdjusted: (
        title: string,
        price: number | string,
        days: number,
    ): Mail => ({
        subject: 'Модератор пересмотрел условия заказа',
        title: 'Условия заказа изменены',
        body: p(
            `Заказ «${title}»: новая цена для вас ${money(price)}, срок ${days} дн. Заказ закреплён за вами, ожидаем подтверждения бизнеса.`,
        ),
    }),
    disputeRejected: (title: string, note: string): Mail => ({
        subject: 'Оспаривание отклонено',
        title: 'Оспаривание отклонено',
        body:
            p(`По заказу «${title}» условия остаются прежними. ${note}`) +
            p(
                'Вы можете принять заказ либо пропустить его (пропуск засчитывается в счётчик).',
            ),
    }),
    businessConfirmTerms: (
        title: string,
        price: number | string,
        days: number,
    ): Mail => ({
        subject: 'Исполнитель предложил новые условия',
        title: 'Подтвердите новые условия',
        body: p(
            `По заказу «${title}» модератор согласовал новые условия: ${money(price)}, срок ${days} дн. Подтвердите их в личном кабинете, чтобы продолжить.`,
        ),
    }),
    termsDeclinedSpecialist: (title: string): Mail => ({
        subject: 'Заказ передан другому исполнителю',
        title: 'Бизнес не согласился на новые условия',
        body: p(
            `Извините, по заказу «${title}» бизнес не захотел менять цену или срок. Заказ передан другому исполнителю, на вас это не влияет.`,
        ),
    }),
    deadlineSoon: (title: string, hours: number): Mail => ({
        subject: 'Дедлайн скоро истекает',
        title: 'Приближается дедлайн',
        body: p(
            `До дедлайна по заказу «${title}» осталось около ${hours} ч. Сдайте работу вовремя, чтобы избежать предупреждения и штрафа.`,
        ),
    }),
    deadlinePassed: (title: string): Mail => ({
        subject: 'Дедлайн по заказу прошёл',
        title: 'Дедлайн просрочен',
        body: p(
            `По заказу «${title}» дедлайн истёк. Вам выдано предупреждение, а из выплаты удерживается процент за каждый день просрочки.`,
        ),
    }),
    deadlinePassedBusiness: (title: string): Mail => ({
        subject: 'Исполнитель просрочил дедлайн',
        title: 'Срок по заказу истёк',
        body: p(
            `Исполнитель не уложился в срок по заказу «${title}». Часть его выплаты будет направлена вам в качестве компенсации, мы следим за ситуацией.`,
        ),
    }),
    orderReassigned: (title: string, compensation: number | string): Mail => ({
        subject: 'Заказ передан другому исполнителю',
        title: 'Подбираем нового исполнителя',
        body: p(
            `Заказ «${title}» передан другому исполнителю. Вам начислена компенсация ${money(compensation)}.`,
        ),
    }),
    orderRemoved: (title: string): Mail => ({
        subject: 'Заказ снят с вас',
        title: 'Заказ передан другому исполнителю',
        body: p(`Заказ «${title}» снят с вас и передан другому исполнителю.`),
    }),
    deliverySubmitted: (title: string): Mail => ({
        subject: 'Работа сдана на проверку',
        title: 'Работа загружена',
        body: p(
            `Ваша работа по заказу «${title}» загружена и проходит автоматические проверки.`,
        ),
    }),
    deliveryInfected: (title: string): Mail => ({
        subject: 'Антивирус нашёл угрозу в архиве',
        title: 'Архив не прошёл проверку',
        body: p(
            `В архиве по заказу «${title}» обнаружена угроза. Файл удалён. Загрузите чистый архив, варн не выдан.`,
        ),
    }),
    deliveryAiFailed: (title: string, notes: string): Mail => ({
        subject: 'Работа не прошла проверку на соответствие ТЗ',
        title: 'Требуется доработка',
        body: p(`Заказ «${title}». Замечания: ${notes}`),
    }),
    readyForBusiness: (title: string): Mail => ({
        subject: 'Работа готова к приёмке',
        title: 'Проверьте результат',
        body: p(
            `Работа по заказу «${title}» прошла проверки. Примите результат или вернув на доработку с указанием причины.`,
        ),
    }),
    revisionRequested: (title: string, reason: string): Mail => ({
        subject: 'Бизнес запросил доработку',
        title: 'Нужна доработка',
        body: p(`Заказ «${title}». Причина: ${reason}`),
    }),
    orderAccepted: (title: string, amount: number | string): Mail => ({
        subject: 'Работа принята, выплата начислена',
        title: 'Заказ принят бизнесом',
        body: p(`Заказ «${title}» принят. Выплата ${money(amount)} оформлена.`),
    }),
    trainingScheduled: (title: string): Mail => ({
        subject: 'Скоро свяжемся по обучению',
        title: 'Обучение сотрудника',
        body: p(
            `Работа по заказу «${title}» принята. Наш специалист свяжется с вашим сотрудником для обучения.`,
        ),
    }),
    orderCompleted: (title: string): Mail => ({
        subject: 'Заказ завершён',
        title: 'Заказ завершён',
        body: p(
            `Заказ «${title}» полностью завершён. Спасибо, что выбрали 180%! Оставьте, пожалуйста, отзыв о платформе.`,
        ),
    }),
    warnIssued: (count: number, reason: string): Mail => ({
        subject: 'Вам выдано предупреждение',
        title: `Предупреждение (${count}/3)`,
        body: p(
            `Причина: ${reason}. Предупреждения сгорают через 90 дней. При трёх предупреждениях аккаунт блокируется.`,
        ),
    }),
    banned: (): Mail => ({
        subject: 'Аккаунт заблокирован',
        title: 'Вы заблокированы',
        body: p(
            'Набрано 3 предупреждения. Вы можете подать апелляцию в личном кабинете.',
        ),
    }),
    appealApproved: (): Mail => ({
        subject: 'Апелляция одобрена',
        title: 'Блокировка снята',
        body: p(
            'Апелляция одобрена, предупреждения обнулены. Вы снова можете получать заказы.',
        ),
    }),
    appealRejected: (note: string): Mail => ({
        subject: 'Апелляция отклонена',
        title: 'Апелляция отклонена',
        body: p(`${note} Следующую апелляцию можно подать через 30 дней.`),
    }),
    verificationApproved: (): Mail => ({
        subject: 'Верификация пройдена',
        title: 'Профиль верифицирован',
        body: p('Данные подтверждены. Теперь вы можете получать заказы.'),
    }),
    verificationRejected: (reason: string): Mail => ({
        subject: 'Верификация отклонена',
        title: 'Верификация не пройдена',
        body: p(
            `Причина: ${reason}. Исправьте данные и отправьте заявку заново.`,
        ),
    }),
};

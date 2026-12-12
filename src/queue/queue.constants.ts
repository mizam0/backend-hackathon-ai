export const QUEUES = {
    mail: 'mail',
    timers: 'timers',
    scan: 'scan',
    matching: 'matching',
} as const;

export type MailJob = {
    to: string;
    subject: string;
    html: string;
};

export type TimerJob =
    | { kind: 'assignment-expire'; assignmentId: string }
    | { kind: 'assignment-remind'; assignmentId: string }
    | { kind: 'payment-due'; orderId: string }
    | { kind: 'payment-grace'; orderId: string }
    | { kind: 'confirm-expire'; orderId: string }
    | { kind: 'deadline-warn'; orderId: string }
    | { kind: 'deadline-passed'; orderId: string }
    | { kind: 'escalate-overdue'; orderId: string };

export type ScanJob = { deliveryId: string };
export type MatchJob = { orderId: string };

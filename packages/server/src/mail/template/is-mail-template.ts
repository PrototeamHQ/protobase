import type { MailTemplate } from './define-template'

/** Whether a config export is an email template. */
export const isMailTemplate = (value: unknown): value is MailTemplate<object> => typeof value === 'object' && value !== null && (value as MailTemplate<object>).kind === 'mail-template' && typeof (value as MailTemplate<object>).render === 'function'

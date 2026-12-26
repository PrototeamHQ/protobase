import type { MergedConfig } from './merge-config'

/** Whether the app takes its mail's bounces and complaints. */
export const mailFeedbackOn = (config: Pick<MergedConfig, 'mailFeedback'>) => config.mailFeedback === true

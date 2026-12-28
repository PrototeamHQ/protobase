import { messages } from '../locale/messages'

export const text = messages('authorize')

const hour = 60 * 60
const day = 24 * hour

/** How long an authorization lasts, in words: hours up to a day, then days. */
export const durationText = (seconds: number) => (seconds <= day ? text('hours', { hours: Math.round(seconds / hour) }) : text('days', { days: Math.round(seconds / day) }))

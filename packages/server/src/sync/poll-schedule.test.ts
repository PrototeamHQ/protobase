import { expect, it } from 'vitest'
import { pollSchedule } from './poll-schedule'

it('writes a whole part of a minute, an hour or a day as a cron schedule', () => {
  expect(['15 seconds', '1 minute', '30 minutes', '1 hour', '1 day'].map((every) => pollSchedule(every, 'every'))).toEqual(['*/15 * * * * *', '*/1 * * * *', '*/30 * * * *', '0 */1 * * *', '0 0 * * *'])
})

it('refuses an interval that no cron schedule keeps', () => {
  for (const every of ['7 minutes', '90 seconds', '2 days', '0']) expect(() => pollSchedule(every, 'every')).toThrow(`every is "${every}": use a whole part of a minute, an hour or a day`)
})

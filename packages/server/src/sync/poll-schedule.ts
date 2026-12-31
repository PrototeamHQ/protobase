import { parseDuration } from '../files/duration'

const units = [
  { ms: 1_000, most: 60, cron: (n: number) => `*/${n} * * * * *` },
  { ms: 60_000, most: 60, cron: (n: number) => `*/${n} * * * *` },
  { ms: 3_600_000, most: 24, cron: (n: number) => `0 */${n} * * *` },
]

/** `every` as a cron schedule, which a whole part of a minute, an hour or a day has. */
export const pollSchedule = (every: string, label: string) => {
  const ms = parseDuration(every, label)
  if (ms === 24 * 3_600_000) return '0 0 * * *'
  for (const { ms: unit, most, cron } of units) {
    const count = ms / unit
    if (Number.isInteger(count) && count >= 1 && count < most && most % count === 0) return cron(count)
  }
  throw new Error(`${label} is "${every}": use a whole part of a minute, an hour or a day, such as "15 seconds", "5 minutes" or "1 day"`)
}

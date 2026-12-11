import type { Context } from 'hono'

/**
 * What a read asks of its live token: `every`, to hear at most once per that many milliseconds, the latest change of
 * each row, as a sidebar that only shows what changed needs.
 */
export type LiveAsk = { every?: number }

/** The bounds of `every`, in milliseconds; a value outside them, or not a whole number, is ignored, as RFC 7240 does. */
export const liveEveryBounds = { min: 100, max: 60_000 }

const everyOf = (parameters: string[]) => {
  for (const parameter of parameters) {
    const [name, value] = parameter.split('=').map((part) => part.trim())
    if (name?.toLowerCase() !== 'every' || !value || !/^\d+$/.test(value)) continue
    const every = Number(value)
    if (every >= liveEveryBounds.min && every <= liveEveryBounds.max) return every
  }
}

/**
 * Whether the request asks for a live token, and how: RFC 7240 `Prefer: live`, alone or among other preferences, in one
 * header or several, with an optional `every` parameter (`Prefer: live; every=1000`), or `?live=1` where a page cannot
 * set headers. False when it does not ask.
 */
export const asksLive = (c: Context): LiveAsk | false => {
  if (c.req.query('live') === '1') return {}
  const header = c.req.header('prefer') ?? ''
  for (const preference of header.split(',')) {
    const [token, ...parameters] = preference.split(';')
    if (token!.split('=', 1)[0]!.trim().toLowerCase() !== 'live') continue
    const every = everyOf(parameters)
    return every === undefined ? {} : { every }
  }
  return false
}

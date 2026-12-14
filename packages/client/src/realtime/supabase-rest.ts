import { reportingNoAnswer } from '../network-error'

/** A table's key and the type of each column its reader may select, which a live read names in `Protobase-Live-Columns`. */
export type LiveColumns = { key: string[]; columns: Record<string, string> }

/**
 * Why a read gave no live token, as `Protobase-Live-Unavailable` says it: the table, the policy or filter, why, and a
 * hint; `ended` when the access token's sign-in session ended, which nothing follows.
 */
export type LiveUnavailable = { table: string; reason: string; hint: string; policy?: string; class?: 'B' | 'C'; filter?: true; ended?: true }

/** What a live read answered: a token of its rows, or why there is none, and the table's columns once it read the table. */
export type LiveRead = { token?: string; unavailable?: LiveUnavailable; columns?: LiveColumns }

/** A read `/api/sb/rest/v1` answered with an error, with its message. */
export class ReadRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReadRefused'
  }
}

export type SupabaseRestOptions = {
  /** The app's supabase-js URL, `<origin>/api/sb`. */
  url: string
  /** The app's publishable key. */
  key: string
  /** The signed-in person's access token, or undefined while nobody is. */
  accessToken?: () => Promise<string | undefined>
  fetch?: typeof fetch
}

const headerJson = <T>(response: Response, name: string) => {
  const value = response.headers.get(name)
  return value === null ? undefined : (JSON.parse(value) as T)
}

/** The table reads of `/api/sb/rest/v1` the channels make, with the key and access token as supabase-js sends them. */
export const supabaseRest = ({ url, key, accessToken, fetch: fetcher = (input, init) => fetch(input, init) }: SupabaseRestOptions) => {
  const send = reportingNoAnswer(fetcher)
  const read = async (table: string, params: readonly [string, string][], headers: Record<string, string> = {}) => {
    const token = await accessToken?.()
    const response = await send(`${url.replace(/\/+$/, '')}/rest/v1/${encodeURIComponent(table)}?${new URLSearchParams([...params])}`, {
      headers: { apikey: key, authorization: `Bearer ${token ?? key}`, ...headers },
      cache: 'no-store',
    })
    if (response.ok) return response
    const body = (await response.json().catch(() => ({}))) as { message?: unknown }
    throw new ReadRefused(typeof body.message === 'string' ? body.message : `The read of ${table} answered ${response.status}`)
  }
  return {
    /** A live token of the rows of `table` the filter `params` keep, or why there is none (`Prefer: live`). */
    live: async (table: string, params: readonly [string, string][]): Promise<LiveRead> => {
      const response = await read(table, [...params, ['limit', '1']], { prefer: 'live' })
      const token = response.headers.get('protobase-live') ?? undefined
      const unavailable = headerJson<LiveUnavailable>(response, 'protobase-live-unavailable')
      const columns = headerJson<LiveColumns>(response, 'protobase-live-columns')
      return { ...(token && { token }), ...(unavailable && { unavailable }), ...(columns && { columns }) }
    },
    /** At most `limit` rows of `table` the filter `params` keep, as JSON. */
    rows: async (table: string, params: readonly [string, string][], limit: number) => (await (await read(table, [...params, ['limit', String(limit)]])).json()) as Record<string, unknown>[],
  }
}

export type SupabaseRest = ReturnType<typeof supabaseRest>

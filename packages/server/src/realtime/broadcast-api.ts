import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Caller } from '../api-keys/resolve-caller'
import { isDatabaseError } from '../error-handler'
import type { Publication } from './broadcast-hub'
import { batchOf, broadcastProblem, publicationOf } from './broadcast-request'
import type { ChannelAccess } from './channel-access'
import { fixedWindows } from './fixed-window'
import { realtimeLimits } from './realtime-limits'

export type BroadcastApiOptions = {
  caller: (request: Request) => Promise<Caller>
  access: ChannelAccess
  report: (error: unknown) => void
  /** Sends the broadcasts to the relay's channels of their topics, and gives those the relay refused. */
  relayed: (publications: readonly Publication[]) => Promise<readonly Publication[]>
  now?: () => number
}

type CallerEnv = { Variables: { caller: Caller } }

const tooFast = () => broadcastProblem(429, 'too-many-broadcasts', 'Too Many Requests', 'Too many messages per second on this topic')

// The content type without its parameters.
const typeOf = (c: Context) => c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase()

const parsedJson = async (c: Context) => {
  try {
    return JSON.parse(await c.req.text()) as unknown
  } catch (error) {
    if (error instanceof SyntaxError) throw broadcastProblem(400, 'invalid-json', 'Bad Request', 'The body is not JSON')
    throw error
  }
}

/**
 * `POST /api/broadcast` and `POST /api/broadcast/:topic/events/:event`, Supabase Realtime's broadcast API, which
 * supabase-js's `send()` on a channel that has not joined and `httpSend()` call: they send to the relay's channels of the
 * topics, which the app joined supabase-js pages to. A request is admitted by the app's key and the token in its bearer,
 * and its body is at most 256 KiB. A private message is sent only when the caller may send broadcasts on its topic by the
 * policies on `realtime.messages`: the batch drops one it may not, as Supabase does, and the single message is refused
 * with 403. A topic takes `realtimeLimits.topicBroadcastsPerSecond` a second in this process; a request over it is
 * refused with 429 and sends nothing. The relay carries JSON objects only, so a binary payload is refused with 415. A
 * message the relay refuses, such as one of an event name it keeps for itself, is answered with 422, after a batch sent
 * its others.
 */
export const broadcastApi = ({ caller, access, report, relayed, now }: BroadcastApiOptions) => {
  const app = new Hono<CallerEnv>()
  const rate = fixedWindows(realtimeLimits.topicBroadcastsPerSecond, 1000, now)

  const admitted: MiddlewareHandler<CallerEnv> = async (c, next) => {
    c.set('caller', await caller(c.req.raw))
    await next()
  }
  const limited = bodyLimit({
    maxSize: realtimeLimits.maxFrameBytes,
    onError: () => {
      throw broadcastProblem(413, 'too-large', 'Payload Too Large', `A broadcast request is at most ${realtimeLimits.maxFrameBytes} bytes`)
    },
  })

  // A policy that fails, such as one calling a function that raises, allows nothing, as on a private channel.
  const mayWrite = (who: Caller, topic: string) =>
    access.write(who, topic.replace(/^realtime:/, ''), 'broadcast').catch((error: unknown) => {
      if (!isDatabaseError(error)) throw error
      report(error)
      return false
    })

  // One check per private topic, one after another so a batch holds one connection at a time.
  const allowed = async (who: Caller, publications: readonly Publication[]) => {
    const topics = new Map<string, boolean>()
    for (const { topic } of publications.filter((publication) => publication.private)) {
      if (!topics.has(topic)) topics.set(topic, await mayWrite(who, topic))
    }
    return publications.filter((publication) => !publication.private || topics.get(publication.topic))
  }

  // Each topic's broadcasts count, all of the request's or none.
  const send = async (publications: readonly Publication[]) => {
    const takes = new Map<string, number>()
    for (const { topic } of publications) takes.set(topic, (takes.get(topic) ?? 0) + 1)
    if (!rate.all(takes)) throw tooFast()
    const refused = await relayed(publications)
    if (refused.length === 0) return
    const events = [...new Set(refused.map(({ event }) => event))].join(', ')
    const sentOthers = refused.length < publications.length ? '; it sent the others' : ''
    throw broadcastProblem(422, 'refused-broadcast', 'Unprocessable Content', `The relay refused the messages of the events ${events}, such as of a name it keeps for itself${sentOthers}`)
  }

  app.post('/', admitted, limited, async (c) => {
    if (typeOf(c) !== 'application/json') throw broadcastProblem(415, 'json-only', 'Unsupported Media Type', 'Send the messages as application/json')
    await send(await allowed(c.var.caller, batchOf(await parsedJson(c))))
    return c.body(null, 202)
  })

  app.post('/:topic/events/:event', admitted, limited, async (c) => {
    if (typeOf(c) !== 'application/json') throw broadcastProblem(415, 'json-only', 'Unsupported Media Type', 'Send the payload as application/json: the relay carries JSON objects only')
    const payload = await parsedJson(c)
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw broadcastProblem(422, 'invalid-broadcast', 'Unprocessable Content', 'Payload must be a JSON object')
    }
    const publication = publicationOf(c.req.param('topic'), c.req.param('event'), payload, c.req.query('private') === 'true')
    if ((await allowed(c.var.caller, [publication])).length === 0) throw broadcastProblem(403, 'unauthorized', 'Forbidden', 'Unauthorized')
    await send([publication])
    return c.body(null, 202)
  })

  return app
}

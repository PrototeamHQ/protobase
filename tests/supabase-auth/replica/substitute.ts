import { randomInt, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import bcrypt from 'bcryptjs'
import type { Run } from '../recording'

// The parameters of a recorded action's statements, for a replay on other values. A parameter the two recorded runs
// agree on is Supabase Auth's constant and stays. One that differs stands for a value of the run: the user's email, id
// or metadata, a session's id, the metadata or password sent, the time, or a value Supabase Auth makes anew (an id, a
// token), which the replay makes anew too, the same wherever the recording used the same one.

/** The values a replay acts on, as a run's context holds them. */
export type Context = Partial<Run['context']>

const bcryptPattern = /^\$2[aby]\$(\d\d)\$/
const timestampPattern = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(\.\d+)?(\+00)?$/
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const alphabets = ['0123456789', '0123456789abcdef', '0123456789abcdefghijklmnopqrstuvwxyz', '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz']

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

const required = <T>(value: T | undefined, name: string) => {
  if (value === undefined) throw new Error(`The replay has no ${name}, which the recorded statements use`)
  return value
}

/** A random string from the smallest alphabet both recorded values are written in, as long as they are. */
const randomLike = (a: string, b: string) => {
  const alphabet = alphabets.find((letters) => [...a, ...b].every((letter) => letters.includes(letter)))
  if (!alphabet || a.length !== b.length) throw new Error(`No rule makes a value like ${JSON.stringify(a)} and ${JSON.stringify(b)}`)
  return Array.from({ length: a.length }, () => alphabet[randomInt(alphabet.length)]).join('')
}

/** The milliseconds since the epoch of `timestamp`, as Postgres writes one in UTC. */
export const timestampMs = (timestamp: string) => {
  const [, date, time, fraction = ''] = timestampPattern.exec(timestamp)!
  return Date.parse(`${date}T${time}${fraction.slice(0, 4)}Z`)
}

/** `timestamp`, as Postgres writes one, moved by `ms`, written the same way with its digits below a millisecond. */
const shiftTime = (timestamp: string, ms: number) => {
  const [, , , fraction = '', zone = ''] = timestampPattern.exec(timestamp)!
  const shifted = new Date(timestampMs(timestamp) + ms).toISOString()
  return `${shifted.slice(0, 10)} ${shifted.slice(11, 23)}${fraction.slice(4)}${zone}`
}

const isObject = (value: Json): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value)
const holds = (object: JsonObject, entries: Record<string, unknown>) => Object.entries(entries).every(([key, value]) => isDeepStrictEqual(object[key], value))

/** The parameters of statement `index` of the recorded action `runs`, for a replay on `context`. */
export const substituter = ([a, b]: [Run, Run], context: Context, now = new Date()) => {
  const made = new Map<string, string>()
  const shift = now.getTime() - Date.parse(a.startedAt)
  const pairs = (key: 'data' | 'before') => Object.keys(a.context[key] ?? {}).map((name) => [a.context[key]![name], b.context[key]?.[name], () => required(context[key], key)[name]] as const)

  const scalar = (x: string, y: string): Json => {
    if (x === y) return x
    for (const key of ['email', 'userId', 'sessionId'] as const) {
      if (x === a.context[key] && y === b.context[key]) return required(context[key], key)
    }
    for (const [ax, bx, value] of [...pairs('data'), ...pairs('before')]) {
      if (x === ax && y === bx) return required(value() as Json | undefined, `value for ${JSON.stringify(x)}`)
    }
    const hash = bcryptPattern.exec(x)
    if (hash && bcryptPattern.test(y)) {
      // Supabase Auth's own hash of the recorded password checks the replica's bcrypt against Go's.
      if (!bcrypt.compareSync(a.context.password!, x)) throw new Error("bcryptjs does not verify Supabase Auth's recorded hash")
      return bcrypt.hashSync(required(context.password, 'password'), bcrypt.genSaltSync(Number(hash[1])).replace(/^\$2b\$/, x.slice(0, 4)))
    }
    if (timestampPattern.test(x) && timestampPattern.test(y)) return shiftTime(x, shift)
    if (!made.has(x)) made.set(x, uuidPattern.test(x) && uuidPattern.test(y) ? randomUUID() : randomLike(x, y))
    return made.get(x)!
  }

  // An object holding the metadata sent loses it and takes the replay's; one holding every key of the user's metadata
  // before the action loses the entries the action left and takes the replay's user's, under what the action changed.
  const object = (x: JsonObject, y: JsonObject): JsonObject => {
    const rest = { ...x }
    const restB = { ...y }
    const { data: dataA, before: beforeA } = a.context
    const { data: dataB = {}, before: beforeB = {} } = b.context
    const sent = !!dataA && Object.keys(dataA).length > 0 && holds(x, dataA) && holds(y, dataB)
    if (sent) {
      for (const key of Object.keys(dataA)) {
        delete rest[key]
        delete restB[key]
      }
    }
    const kept = !!beforeA && Object.keys(beforeA).length > 0 && Object.keys(beforeA).every((key) => key in x)
    if (kept) {
      for (const key of Object.keys(beforeA)) {
        if (!isDeepStrictEqual(rest[key], beforeA[key]) || !isDeepStrictEqual(restB[key], beforeB[key])) continue
        delete rest[key]
        delete restB[key]
      }
    }
    if (!isDeepStrictEqual(Object.keys(rest).sort(), Object.keys(restB).sort())) throw new Error(`The two runs wrote objects of different keys: ${JSON.stringify(x)}, ${JSON.stringify(y)}`)
    const changed = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, json(value, restB[key]!)]))
    return { ...(kept ? (required(context.before, 'before') as JsonObject) : {}), ...changed, ...(sent ? (required(context.data, 'data') as JsonObject) : {}) }
  }

  const json = (x: Json, y: Json): Json => {
    if (typeof x === 'string' && typeof y === 'string') return scalar(x, y)
    if (isDeepStrictEqual(x, y)) return x
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length) return x.map((item, index) => json(item, y[index]!))
    if (isObject(x) && isObject(y)) return object(x, y)
    throw new Error(`No rule makes a value like ${JSON.stringify(x)} and ${JSON.stringify(y)}`)
  }

  const parameter = (x: string | null, y: string | null) => {
    if (x === null || y === null) return x === y ? null : json(x, y)
    if (/^[[{]/.test(x) && /^[[{]/.test(y)) return JSON.stringify(json(JSON.parse(x), JSON.parse(y)))
    return scalar(x, y)
  }

  return (index: number) => a.statements[index]!.params.map((x, i) => parameter(x, b.statements[index]!.params[i]!))
}

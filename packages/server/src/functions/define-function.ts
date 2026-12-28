import type { AppPeopleDirectory } from '../better-auth/organizations/app-people'
import type { FunctionDocuments } from '../documents/function-documents'
import type { ScopedDb } from '@protobase/query'
import type { Capability } from '@protobase/schema'
import type { Caller } from '../api-keys/resolve-caller'
import type { FunctionProvider } from '../better-auth/openid-provider/device-access'
import type { CallsAccess } from '../calls/calls-access'
import type { DecryptField } from '../encryption/decrypt-field-types'
import type { ChannelSender } from '../channels/channel-sender'
import type { LiveRefresh } from '../live/refresh/live-refresh'
import type { PersonalMail } from '../personal-mail/personal-mailer'
import type { Session } from '../types'
import type { SocketEvents } from './function-socket'
import { onTarget, type FunctionAccess } from './on-target'
import { badRequest } from '../problem'
import { readJson } from './read-json'
import { readQuery } from './read-query'
import type { FunctionRecords } from './records'
import { validateAsync, type StandardSchema } from './validate'

/** What every function gets: its name and the raw database. */
export type PublicFunctionContext = {
  /** The function's name, as in `/api/functions/<name>`. */
  name: string
  /**
   * The database, with no access rules or row filters, and the tenant scope of `.tenant()` resources neither: privileged
   * work only. The tables whose rows belong to one organization, `member`, `invitation` and `personal_access_token`, it
   * keeps to the caller's (`ScopedDb`); a public function's to none, so it reads none of their rows and writes none.
   * `db.unscoped('<reason>')` reads them all.
   */
  db: ScopedDb
  /** Broadcasts to the channel of a record, as the server, to whoever is on it (see `/api/channels`). */
  channels: ChannelSender
  /** The caller, through the app's own `authenticate`: rejects with a 401 problem when the request carries no valid token. */
  caller: () => Promise<FunctionCaller>
  /**
   * Answers a WebSocket upgrade with a socket: return its response. A request that is no upgrade is a 426 problem. While
   * the socket is open, the caller of a protected function, and of a public one once `caller()` resolved, is checked
   * again every minute: their credential, the function's roles, and the same user, tenant, organization and roles. The
   * socket closes with 1008 once they would be refused. The function's own checks, such as access to one record, are
   * not repeated unless it passes them as `recheck`. `maxMessageBytes` lowers the largest message the socket takes.
   */
  acceptWebSocket: (events: SocketEvents) => Response
  /** Admits a member to a call's media, over the socket the function accepts: see `CallsAccess`. */
  calls: CallsAccess
  /** Tells a person's open pages to read again once their access changed: `live.refresh({ user })`, see `LiveRefresh`. */
  live: LiveRefresh
  /** The app's people, when it has its own sign-in with organizations off. */
  people?: AppPeopleDirectory
}

/** Who called a function, and the app's resources as them. */
export type FunctionCaller = {
  session: Session
  /** The app's resources as this caller, under the same access rules, row filters and tenant scope as the REST API. */
  records: FunctionRecords
  /** The app's documents drawn as this caller reads their records (`document()`), such as an invoice's PDF to attach. */
  documents: FunctionDocuments
}

/** What a function that needs a signed-in caller gets: the caller resolved before it runs. */
export type FunctionContext = PublicFunctionContext & FunctionCaller & {
  /**
   * The cleartext of an `.encrypted()` field of one record, or `null` when it is empty: privileged like `db`, with no
   * access rules or tenant scope. Each read is audited as a reveal, naming this function and its caller, and fails when
   * the audit does. Not on a public function's context: a public function that needs a value enqueues a job.
   */
  decryptField: DecryptField
  /**
   * Mail from the caller's own mailbox, through the mail provider they linked (`auth.personalMail`), attachments and
   * all: `personalMail.send({ to, subject, text, html, attachments })`, or an email template's `send(to, data,
   * context.personalMail, { attachments })`. It goes out from the From address record `sender_address_id` names, through
   * that record's mailbox connection (`send({ sender_address_id, ... })`), else from the caller's default address, else
   * their mailbox's own: an id that is not one of the caller's is refused with a 404 problem, and an address the mailbox
   * cannot send as (`sender_address_failed`), one still `pending` or one on no connection (`sender_address_detached`)
   * with a 409, sending nothing. `sender(address?)` answers the record an address stands for, with its id, state and own
   * signature, `senders()` every address the caller may choose, and `refresh()` lists the send-as addresses of each
   * mailbox whose provider can. Rejects with a `PersonalMailError`, sending nothing, when they linked no
   * mailbox (`not_linked`) or the link no longer works (`link_expired`); thrown on, it answers as a 409 problem with
   * that `code`. With `auth.personalMail: []`, which names no mail provider to link, `send`, `sender` and `senders`
   * reject with `not_configured` the same way, and `refresh()` lists nothing. Only someone signed in as themselves sends from their mailbox: staff signed in as them, or an outside
   * app acting for them, is refused with a 403 problem. Not on a public function's context.
   */
  personalMail: PersonalMail
  /** Device sign-in for the caller's own browser or one of their MCP connections, with auth.openIdProvider. */
  openIdProvider: FunctionProvider
}

/** What a function gets at `/api/sb/functions/v1/<name>`, where supabase-js calls it: the caller its keys and token make. */
export type KeyFunctionContext = {
  name: string
  /** The database as a public function's: no organization's rows of the tables that hold them. */
  db: ScopedDb
  /** The caller of the `apikey` header and bearer token: rejects with a 401 problem when they admit nobody. */
  caller: () => Promise<Caller>
  /** Tells a person's open pages to read again once their access changed: `live.refresh({ user })`, see `LiveRefresh`. */
  live: LiveRefresh
}

/** A Web-standard handler. Its request's path is the part after `/api/functions/<name>`: `/` or `/more/parts`. */
export type FunctionHandler = (request: Request, context: FunctionContext) => Response | Promise<Response>

export type PublicFunctionHandler = (request: Request, context: PublicFunctionContext) => Response | Promise<Response>

/** Any app with a Hono-style `fetch`, such as `new Hono()`: its `c.env` is the function's context. */
export type FunctionApp<Context = FunctionContext> = { fetch: (request: Request, env: Context) => Response | Promise<Response> }

/** `hono/cors` options: an origin, a list of them, or a function of the request's origin. */
export type CorsOptions = {
  origin: string | string[] | ((origin: string) => string | undefined | null)
  allowMethods?: string[]
  allowHeaders?: string[]
  exposeHeaders?: string[]
  maxAge?: number
  credentials?: boolean
}

type SharedOptions = {
  /** Answers CORS preflights before authentication and adds the CORS headers to every response, problems included. */
  cors?: CorsOptions
  /**
   * Its queries through `db` may run up to 30 seconds instead of the database's own limit, on a connection kept for
   * such work: for imports, reports and other bulk work. Its `records` keep the API's limit.
   */
  longQueries?: boolean
  /**
   * Also answers at `/api/sb/functions/v1/<name>`, as Supabase's `verify_jwt` does, where the app's publishable key alone
   * admits a caller. For functions moved from Supabase; not together with `roles`, `capability` or `strongSignIn`.
   */
  supabase?: boolean
}

/** A function anyone may call, such as a webhook; it can still ask for a caller with `context.caller()`. */
export type PublicFunctionOptions = SharedOptions & { public: true }

export type ProtectedFunctionOptions = SharedOptions & {
  public?: false
  /** The caller needs one of these roles, otherwise the call is a 403 problem. */
  roles?: string[]
  /**
   * The caller's roles must grant all of this capability (`roles.holds`), such as `vms.update`, otherwise the call is a
   * 403 problem. Needs the app's `roles`; not together with `roles` here.
   */
  capability?: Capability
  /** The validated JSON body field holding the target primary key of a grantable action. Runs in a transaction. */
  target?: string
  /**
   * The call needs a sign-in that proved a passkey or a second step in the last `minutes` (15 by default), or, for an
   * account with neither, an emailed confirmation code, as a field's `.strongSignIn()` does; otherwise it is a 403
   * `strong-sign-in-required` problem carrying `minutes`, before the function runs. A flow that calls it asks the person
   * to confirm it's them, then calls it again.
   */
  strongSignIn?: true | { minutes?: number }
}

export type FunctionOptions = PublicFunctionOptions | ProtectedFunctionOptions

/**
 * Schemas the request must match, such as zod objects: the handler gets what they parsed as `context.query` and
 * `context.body`, typed by them. A request one refuses is a 400 problem, and the handler does not run.
 */
export type InputSchemas<Query, Body> = QueryOption<Query> & BodyOption<Body>

/** `never` stands for no schema, so a handler is typed with a value only when its schema is there. */
type QueryOption<Query> = [Query] extends [never] ? { query?: undefined } : {
  /**
   * The URL's query parameters: each a string, or a list of strings when it is given more than once. Parameters the
   * schema refuses are an `invalid-query` problem.
   */
  query: StandardSchema<Query>
}

type BodyOption<Body> = [Body] extends [never] ? { body?: undefined } : {
  /**
   * The JSON body. One that is no JSON is a `malformed-json` problem, one the schema refuses `invalid-body`. The request
   * still holds the raw body, as for checking a signature.
   */
  body: StandardSchema<Body>
}

/** What a function with `InputSchemas` gets: its context and what each given schema parsed; `never` stands for no schema. */
export type WithInput<Context, Query, Body> = Context & ([Query] extends [never] ? unknown : { query: Query }) & ([Body] extends [never] ? unknown : { body: Body })

type GivenSchemas = { query?: StandardSchema; body?: StandardSchema }

/** A function as `createAdmin` serves it: its options, what answers its requests, and the schemas its input is documented by. */
export type ApiFunction = { schemas?: GivenSchemas } & (
  | { kind: 'function'; options: PublicFunctionOptions; handler: PublicFunctionHandler | FunctionApp<PublicFunctionContext> }
  | { kind: 'function'; options: ProtectedFunctionOptions; handler: FunctionHandler | FunctionApp }
)

/** What a function file may default-export: `defineFunction(...)`, a bare handler or a Hono app (both protected). */
export type FunctionSource = ApiFunction | FunctionHandler | FunctionApp

/**
 * A function of your own, served at `/api/functions/<name>`. Without options it needs a signed-in caller, through the
 * app's `authenticate`, and with the app's `roles` one whose roles hold `*`; `{ roles }` or `{ capability }` opens it
 * to more, `{ public: true }` to anyone, as for a webhook. `{ supabase: true }` serves it at `/api/sb/functions/v1/<name>` too.
 */
export function defineFunction(handler: FunctionHandler | FunctionApp): ApiFunction
export function defineFunction<Query = never, Body = never>(
  options: PublicFunctionOptions & InputSchemas<Query, Body>,
  handler: (request: Request, context: WithInput<PublicFunctionContext, NoInfer<Query>, NoInfer<Body>>) => Response | Promise<Response>,
): ApiFunction
export function defineFunction(options: PublicFunctionOptions, handler: PublicFunctionHandler | FunctionApp<PublicFunctionContext>): ApiFunction
export function defineFunction<Query = never, Body = never>(
  options: ProtectedFunctionOptions & InputSchemas<Query, Body>,
  handler: (request: Request, context: WithInput<FunctionContext, NoInfer<Query>, NoInfer<Body>>) => Response | Promise<Response>,
): ApiFunction
export function defineFunction(options: ProtectedFunctionOptions, handler: FunctionHandler | FunctionApp): ApiFunction
export function defineFunction(first: FunctionOptions | FunctionHandler | FunctionApp, handler?: unknown): ApiFunction {
  if (handler === undefined) return { kind: 'function', options: {}, handler: first as FunctionHandler | FunctionApp }
  const { query, body, ...options } = first as FunctionOptions & GivenSchemas
  if ('target' in options && !body) throw new Error('A record target needs a body schema')
  if (!query && !body) return { kind: 'function', options, handler } as ApiFunction
  if (typeof handler !== 'function') throw new Error('A function with a query or body schema takes a (request, context) handler, not an app')
  const schemas = { ...(query && { query }), ...(body && { body }) }
  return { kind: 'function', options, handler: 'target' in options ? handler as FunctionHandler : withInput(schemas, handler as FunctionHandler), schemas } as ApiFunction
}

// Parse the query, then the body, leaving the request's own body unread.
const readInput = async (request: Request, { query, body }: GivenSchemas) => ({
  ...(query && { query: await validateAsync(query, readQuery(request), 'invalid-query') }),
  ...(body && { body: await readJson(request.clone(), body) }),
})

const withInput = (schemas: GivenSchemas, handler: FunctionHandler): FunctionHandler =>
  async (request, context) => handler(request, { ...context, ...await readInput(request, schemas) })

const isApp = (value: unknown): value is FunctionApp => typeof value === 'object' && value !== null && typeof (value as FunctionApp).fetch === 'function'

const isApiFunction = (value: unknown): value is ApiFunction => typeof value === 'object' && value !== null && (value as ApiFunction).kind === 'function'

/** A function's name is its URL segment: letters, digits, `-` and `_`, starting with a letter or digit. */
export const functionNamePattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

/** The function a source stands for; anything else is an error naming it. */
export const toApiFunction = (name: string, source: unknown): ApiFunction => {
  if (!functionNamePattern.test(name)) throw new Error(`The function name "${name}" is not a URL segment: use letters, digits, - and _`)
  if (isApiFunction(source)) {
    if ('target' in source.options && (!source.schemas?.body || typeof source.handler !== 'function')) throw new Error(`The function "${name}" needs a body schema and a handler for its target`)
    if (typeof source.handler !== 'function' && !isApp(source.handler)) throw new Error(`The function "${name}" has no handler: pass a (request, context) function or a Hono app`)
    return source
  }
  if (typeof source === 'function' || isApp(source)) return defineFunction(source as FunctionHandler | FunctionApp)
  throw new Error(`The function "${name}" must default-export defineFunction(...), a (request, context) handler or a Hono app`)
}

export const refuseTargetSocket = (): never => {
  throw badRequest('invalid-socket-target', 'A targeted function cannot open a socket')
}

/** Calls a function's handler or app with its request and context; anything but a Response is an error. */
export const invokeFunction = async (name: string, fn: ApiFunction, request: Request, context: PublicFunctionContext | FunctionContext | KeyFunctionContext, access?: FunctionAccess) => {
  const { handler } = fn
  if (!fn.options.public && fn.options.target) {
    if (!('session' in context) || typeof handler !== 'function') throw new Error(`The function "${name}" needs a signed-in caller and a handler`)
    const { target, capability } = fn.options
    const input = await readInput(request, fn.schemas!)
    const body = input.body
    const key = body && typeof body === 'object' && Object.hasOwn(body, target) ? Reflect.get(body, target) : undefined
    return onTarget(access, context.session, capability!, key, context.db, async (db, records) => {
      const caller = async () => ({ session: context.session, documents: context.documents, records })
      const response = await handler(request, { ...context, ...input, db, records, caller, acceptWebSocket: refuseTargetSocket })
      if (!(response instanceof Response)) throw new Error(`The function "${name}" returned no Response`)
      return response
    })
  }
  const response: unknown = isApp(handler) ? await handler.fetch(request, context as FunctionContext) : await (handler as FunctionHandler)(request, context as FunctionContext)
  if (!(response instanceof Response)) throw new Error(`The function "${name}" returned no Response`)
  return response
}

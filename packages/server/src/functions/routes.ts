import type { AppPeople } from '../better-auth/organizations/app-people'
import type { Locale } from '@protobase/schema/internal'
import { Hono, type ErrorHandler } from 'hono'
import { cors } from 'hono/cors'
import type { UpgradeWebSocket } from 'hono/ws'
import type { Db } from '@protobase/query'
import type { DeviceProvider } from '../better-auth/openid-provider/device-access'
import type { CallsService } from '../calls/calls-service-type'
import type { FieldDecrypter } from '../encryption/decrypt-field-types'
import type { PersonalMail } from '../personal-mail/personal-mailer'
import { forbidden, notFound, unauthorized } from '../problem'
import { isSocketTicket, spentTickets, ticketedRequest, ticketId } from './socket-ticket'
import type { Authenticator, Session } from '../types'
import { socketAcceptor } from './accept-socket'
import type { ChannelSender } from '../channels/channel-sender'
import { liveRefresh, type LiveRefresh } from '../live/refresh/live-refresh'
import type { ApiFunction, FunctionCaller } from './define-function'
import { invokeFunction } from './invoke-function'
import { protectedContext, publicContext, runCall } from './function-context'
import { functionGate, requireCaller, requireGate, type FunctionGate, type FunctionAccess } from './function-gate'
import type { AppScope } from '../organization-scope/app-scope'
import type { FunctionRecords } from './records'
import { noDocuments, type FunctionDocuments } from '../documents/function-documents'
import { sameCaller } from './same-caller'

export type FunctionRoutesInput = {
  /** Where the functions live, such as `/api/functions`; each is at `<basePath>/<name>`. */
  basePath: string
  functions: Record<string, ApiFunction>
  authenticate: Authenticator
  /** The app's roles and default access, which decide who may call a protected function (see `functionGate`). */
  access: FunctionAccess
  db: Db
  /** The app's organization scope (`appScope`): a function's `db` keeps the tables whose rows belong to one organization to its caller's. */
  scope: () => Promise<AppScope>
  records: (session: Session) => FunctionRecords
  /** The app's documents as a caller; without them, drawing one rejects. */
  documents?: (session: Session) => FunctionDocuments
  /** The app's read of encrypted fields, which a protected function's context binds to the function and its caller. */
  decryptField: FieldDecrypter
  /** Mail from a user's own mailbox, a protected function's `personalMail` for its caller; without it, sending rejects. */
  personalMailer?: (userId: string) => PersonalMail
  /** The app's OpenID provider, bound to the caller only for protected functions. */
  provider?: DeviceProvider
  /** What a function broadcasts to record channels with. */
  channels: ChannelSender
  /** What a function tells a person's open pages to read again with; without it, an app without the relay, it does nothing. */
  live?: LiveRefresh
  onError: ErrorHandler
  /** After a call ended, its writes through `db` committed: has the change dispatcher deliver them now, as after an API write. */
  wake: () => void
  /**
   * The host's WebSocket upgrade, `@hono/node-server`'s `upgradeWebSocket`, the only one supported: function sockets use
   * its `ws` socket's send callback and `bufferedAmount`. Without it, `acceptWebSocket` is a 500.
   */
  upgradeWebSocket?: UpgradeWebSocket
  /** The caller of an upgrade request, which may come with a cookie instead of a token; defaults to `authenticate`. */
  upgradeAuthenticate?: Authenticator
  /** The app's secret, which seals the socket tickets an upgrade may come with instead (`sealSocketTicket`); without it, none opens. */
  socketTicketSecret?: string
  /** Spends a socket ticket's id, every process of the app counting together; whether it was still unused. This process's own count without. */
  spendTicket?: (id: string) => Promise<boolean>
  /** The app's calls, which functions admit members to; without them, `calls.join` rejects. */
  calls?: CallsService
  people?: AppPeople
  locale?: Locale
  report: (error: unknown) => void
}

// The request as the function sees it: the same request, its path relative to the function.
export const relativeRequest = (request: Request, prefix: string) => {
  const url = new URL(request.url)
  url.pathname = url.pathname.slice(prefix.length) || '/'
  return new Request(url, request)
}

const personalMailOff = () => Promise.reject(new Error('Personal mail is off: name the mail providers people may link in auth.personalMail, such as ["gmail"]'))

export const noPersonalMail = (): PersonalMail => ({ send: personalMailOff, sender: personalMailOff, senders: personalMailOff, refresh: personalMailOff })

const isUpgrade = (request: Request) => request.headers.get('upgrade')?.toLowerCase() === 'websocket'

/**
 * Every function at `<basePath>/<name>` and below, any method. A protected function authenticates the request first, so
 * a call without a valid token is the authenticator's 401 problem, and one its gate refuses a 403; a public one gets the caller only when it asks. Each
 * call runs as background work, so calls that hold the database for long leave a connection to page requests. Once a
 * call ends, failed or not, `wake` runs, so what it wrote reaches open pages without waiting for the dispatcher's poll.
 * A function may answer an upgrade with a socket, only once it returned. While it is open, its caller is checked again
 * every minute: a protected function's always, a public one's once `caller()` resolved.
 */
export const functionRoutes = ({ basePath, functions, authenticate, access, db, records, documents = noDocuments, channels, live = liveRefresh(undefined), decryptField, personalMailer = noPersonalMail, provider, onError, wake, upgradeWebSocket, upgradeAuthenticate = authenticate, socketTicketSecret, spendTicket = spentTickets().spend, calls, people, locale, report, scope }: FunctionRoutesInput) => {
  const app = new Hono().basePath(basePath)
  app.onError(onError)
  // An upgrade with a socket ticket comes as the page that asked for it, with the ticket's parameters, only with a fresh
  // one, once, and only to open its function's own socket: the GET of the function's path, no other method or path below
  // it. The socket's checks sign in with what the ticket held again, as long as its session stands
  const ticketed = async (request: Request, name: string, own: string) => {
    if (!isUpgrade(request)) return request
    const url = new URL(request.url)
    const ticket = url.searchParams.get('ticket')
    if (!isSocketTicket(ticket)) return request
    if (!socketTicketSecret) throw unauthorized('This app makes no socket tickets')
    if (request.method !== 'GET' || url.pathname.replace(/\/$/, '') !== own) throw unauthorized(`A socket ticket opens only the socket of ${name}, a GET of ${own}`)
    const opened = await ticketedRequest(socketTicketSecret, request, name, ticket)
    if (!(await spendTicket(ticketId(ticket)))) throw unauthorized('This socket ticket was used: ask for a new one')
    return opened
  }
  const sessionOf = (request: Request) => (isUpgrade(request) ? upgradeAuthenticate(request) : authenticate(request))
  const callerOf = async (request: Request): Promise<FunctionCaller> => {
    const session = await sessionOf(request)
    return { session, records: records(session), documents: documents(session) }
  }
  const call = (fn: ApiFunction, subject: string, work: () => Promise<Response>) => runCall(fn, subject, wake, work)
  const contextInput = { db, scope, channels, live, decryptField, personalMailer, provider, ...(calls && { calls }), ...(people && { people }), ...(locale && { locale }) }
  // The caller as they would be now: refused, or changed, closes the socket so it reconnects as who they are.
  const recheckCaller = async (name: string, gate: FunctionGate, request: Request, first: Session) => {
    const again = await upgradeAuthenticate(request)
    requireGate(name, gate, again)
    if (!sameCaller(first, again)) throw forbidden('caller-changed', 'Your access changed: open the socket again')
  }

  for (const [name, fn] of Object.entries(functions)) {
    const prefix = `${basePath}/${name}`
    const { options } = fn
    const gate = functionGate(name, options, access)
    if (options.cors) app.use(`/${name}/*`, cors(options.cors))
    app.all(`/${name}/*`, (c) => call(fn, `${c.req.method} ${c.req.path}`, async () => {
      const raw = await ticketed(c.req.raw, name, prefix)
      const request = relativeRequest(raw, prefix)
      if (options.public) {
        let caller: Promise<FunctionCaller> | undefined
        let admitted: Session | undefined
        const resolveCaller = () => (caller ??= callerOf(raw).then((resolved) => ((admitted = resolved.session), resolved)))
        // Only a caller the function asked for ties the socket to them, from the next minute's check on.
        const recheck = async () => {
          if (admitted) await recheckCaller(name, gate, raw, admitted)
        }
        const acceptor = socketAcceptor({ c, upgradeWebSocket, report, recheck })
        return acceptor.answer(name, await invokeFunction(name, fn, request, await publicContext(contextInput, name, resolveCaller, acceptor.accept, raw.headers)))
      }
      const caller = await callerOf(raw)
      await requireCaller(name, gate, options, caller.session)
      const recheck = () => recheckCaller(name, gate, raw, caller.session)
      const acceptor = socketAcceptor({ c, upgradeWebSocket, report, recheck })
      return acceptor.answer(name, await invokeFunction(name, fn, request, await protectedContext(contextInput, name, caller, raw.headers, acceptor.accept), access))
    }))
  }
  app.all('/*', (c) => {
    throw notFound(`There is no function at ${c.req.path}`)
  })
  return app
}

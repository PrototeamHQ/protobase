import { appPeopleDirectory, type AppPeople } from '../better-auth/organizations/app-people'
import { scopedDb, type Db } from '@protobase/query'
import type { Locale } from '@protobase/schema/internal'
import { auditOrigin } from '../audit/origin'
import { runInBackground } from '../background-work'
import { noProvider, type DeviceProvider } from '../better-auth/openid-provider/device-access'
import { callsAccess } from '../calls/calls-access'
import type { CallsService } from '../calls/calls-service-type'
import type { FieldDecrypter } from '../encryption/decrypt-field-types'
import type { ChannelSender } from '../channels/channel-sender'
import type { LiveRefresh } from '../live/refresh/live-refresh'
import { headersLocale } from '../locale/request-locale'
import { callerDb, type AppScope } from '../organization-scope/app-scope'
import type { PersonalMail } from '../personal-mail/personal-mailer'
import { namingTimeouts } from '../statement-timeout'
import type { ApiFunction, FunctionCaller, FunctionContext, PublicFunctionContext } from './define-function'
import { ownMailbox } from './own-mailbox'

/** What a function's context is made of, whoever calls it and however. */
export type FunctionContextInput = {
  db: Db
  scope: () => Promise<AppScope>
  channels: ChannelSender
  live: LiveRefresh
  decryptField: FieldDecrypter
  personalMailer: (userId: string, organizationId?: string | null) => PersonalMail
  provider?: DeviceProvider
  calls?: CallsService
  people?: AppPeople
  locale?: Locale
}

/** The context of a public function: it works in no organization, also once it asks for its caller. */
export const publicContext = async (input: FunctionContextInput, name: string, caller: () => Promise<FunctionCaller>, acceptWebSocket: PublicFunctionContext['acceptWebSocket'], headers: Headers): Promise<PublicFunctionContext> => {
  const people = await appPeopleDirectory(input.people)
  return {
    name,
    db: scopedDb(input.db, (await input.scope()).tables, undefined),
    channels: input.channels,
    live: input.live,
    caller,
    acceptWebSocket,
    calls: callsAccess(input.calls, caller, input.locale ?? headersLocale(headers)),
    ...(people && { people }),
  }
}

/**
 * The context of a protected function for `caller`, admitted by its gate: its `db` keeps to their organization, and its
 * reveals are audited as theirs, from the request's `headers`.
 */
export const protectedContext = async (input: FunctionContextInput, name: string, caller: FunctionCaller, headers: Headers, acceptWebSocket: FunctionContext['acceptWebSocket']): Promise<FunctionContext> => {
  const { user } = caller.session
  const reader = { function: name, actor: { id: user.id, roles: [...user.roles] }, origin: auditOrigin(headers) }
  const scope = await input.scope()
  const people = await appPeopleDirectory(input.people)
  return {
    name,
    db: callerDb(input.db, scope, caller.session),
    channels: input.channels,
    live: input.live,
    ...caller,
    caller: async () => caller,
    decryptField: input.decryptField(reader),
    openIdProvider: input.provider?.(caller.session, 'function') ?? noProvider,
    personalMail: ownMailbox(caller.session, input.personalMailer),
    acceptWebSocket,
    calls: callsAccess(input.calls, async () => caller, input.locale ?? headersLocale(headers)),
    ...(people && { people }),
  }
}

/**
 * Runs one call of `fn` as background work, with the long queries it asked for; a query the database stopped names the
 * call by `subject`. Once it ends, failed or not, `wake` runs, so what it wrote reaches open pages.
 */
export const runCall = (fn: ApiFunction, subject: string, wake: () => void, work: () => Promise<Response>) => {
  const { longQueries } = fn.options
  return runInBackground(() => namingTimeouts(subject, { kind: longQueries ? 'long' : 'database' }, work).finally(wake), { longQueries })
}

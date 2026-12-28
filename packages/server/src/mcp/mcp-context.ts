import { assistantRecords } from '../assistant/records'
import { readableResources } from '../assistant/readable-resources'
import type { Locale } from '@protobase/schema/internal'
import type { ToolContext } from '../assistant/tools'
import { noProvider, type DeviceProvider } from '../better-auth/openid-provider/device-access'
import { toolComments } from '../comments/tool-comments'
import type { Deps } from '../deps'
import type { FunctionCalls } from '../functions/function-calls'
import { acceptedTags } from '../locale/request-locale'
import { mcpActions } from './mcp-actions'
import type { Meta } from '../meta'
import { callerDb, type AppScope } from '../organization-scope/app-scope'
import type { Session } from '../types'

/**
 * What tools get over MCP for `session`: its records, their comments, the resources it may read and its named actions,
 * under its access rules, and `locale`, the language its approvals are asked in; the app's own texts are in the best
 * language `request` accepts. `requestURL` is the MCP request's. Nothing shows beside a tool's result, and `mcpServer`
 * gives each call its own input and cancellation signal. Pass the app's `scope` for the caller's database.
 */
export const mcpToolContext = (deps: Deps, meta: Pick<Meta, 'forCaller'>, session: Session, { locale, request, requestURL, calls, provider, scope }: { locale?: Locale; request?: Request; requestURL: string; calls: FunctionCalls; provider?: DeviceProvider; scope?: AppScope }): Omit<ToolContext, 'approve'> => {
  const preferred = acceptedTags(request?.headers.get('accept-language') ?? '')
  return {
    session,
    ...(locale && { locale }),
    ...(scope && { db: callerDb(deps.db, scope, session) }),
    signal: request?.signal,
    openIdProvider: provider?.(session, 'mcp') ?? noProvider,
    records: assistantRecords(deps, session),
    comments: toolComments(deps, session, requestURL),
    resources: () => readableResources(meta, session, preferred),
    actions: mcpActions({ deps, meta, calls, session, preferred, request: request ?? new Request(requestURL) }),
    show: () => {},
  }
}

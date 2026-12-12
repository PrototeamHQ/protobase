import { assistantRecords } from '../assistant/records'
import { readableResources } from '../assistant/readable-resources'
import type { Locale } from '@protobase/schema/internal'
import type { ToolContext } from '../assistant/tools'
import { toolComments } from '../comments/tool-comments'
import type { Deps } from '../deps'
import type { FunctionCalls } from '../functions/function-calls'
import { acceptedTags } from '../locale/request-locale'
import { mcpActions } from './mcp-actions'
import type { Meta } from '../meta'
import type { Session } from '../types'

/**
 * What tools get over MCP for `session`: its records, their comments, the resources it may read and its named actions,
 * under its access rules, and `locale`, the language its approvals are asked in; the app's own texts are in the best
 * language `request` accepts. `requestURL` is the MCP request's. Nothing shows beside a tool's result, and `mcpServer`
 * gives each call its own `approve`.
 */
export const mcpToolContext = (deps: Deps, meta: Pick<Meta, 'forCaller'>, session: Session, { locale, request, requestURL, calls }: { locale?: Locale; request?: Request; requestURL: string; calls: FunctionCalls }): Omit<ToolContext, 'approve'> => {
  const preferred = acceptedTags(request?.headers.get('accept-language') ?? '')
  return {
    session,
    ...(locale && { locale }),
    records: assistantRecords(deps, session),
    comments: toolComments(deps, session, requestURL),
    resources: () => readableResources(meta, session, preferred),
    actions: mcpActions({ deps, meta, calls, session, preferred, request: request ?? new Request(requestURL) }),
    show: () => {},
  }
}

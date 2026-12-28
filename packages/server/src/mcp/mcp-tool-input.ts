import { CLIENT_CAPABILITIES_META_KEY, inputRequired, inputResponse, type ClientCapabilities, type ServerContext } from '@modelcontextprotocol/server'
import type { Locale } from '@protobase/schema/internal'
import type { ApprovalRequest } from '../assistant/approval'
import type { ToolForm, ToolFormAnswer } from '../assistant/tools'
import { messages } from '../locale/messages'
import { badRequest } from '../problem'
import { approvalAsked, approvedUnasked, asksForms, mcpApproval } from './mcp-approval'
import type { McpApprovals } from './mcp-approval-store'
import { fitsFormData, formPrefix } from './mcp-form-store'

// The SDK's published types leave the envelope's shape empty. The 2026 protocol carries capabilities here.
const capabilitiesOf = (envelope: object | undefined) => (envelope as Record<string, ClientCapabilities | undefined> | undefined)?.[CLIENT_CAPABILITIES_META_KEY]
const formKey = (nonce: string) => `form-${nonce}`
const text = messages('mcp/approval')

/** Read one round of input. Only an approval request can put a nonce in the hands of approve. */
export const toolInput = async (request: ServerContext['mcpReq'], approvals: McpApprovals, bound: () => { scope: string; call: string }, unasked: boolean, locale: Locale = 'en') => {
  const capabilities = capabilitiesOf(request.envelope)
  const canAsk = asksForms(capabilities)
  const requestState = request.requestState()
  const { inputResponses } = request
  const { forms } = approvals
  let form: { answer: ToolFormAnswer; expiresAt: number } | undefined
  let approvalNonce: string | undefined
  const invalid = () => badRequest('invalid-form', text(locale)('invalidForm'))
  if (typeof requestState === 'string' && requestState.startsWith(formPrefix)) {
    const { scope, call } = bound()
    const pending = await forms?.check(scope, call, requestState)
    if (!pending) throw invalid()
    const { expiresAt } = pending
    if ('answer' in pending) {
      // The form was answered on the previous call. This round is for the separate approval.
      form = { answer: pending.answer, expiresAt }
      approvalNonce = pending.nonce
    } else {
      const answer = inputResponse(inputResponses, formKey(pending.nonce))
      if (answer.kind !== 'elicit' || (answer.content !== undefined && !fitsFormData(answer.content))) throw invalid()
      form = { answer: { state: pending.state, action: answer.action, ...(answer.content && { content: answer.content }) }, expiresAt }
    }
  } else if (Object.keys(inputResponses ?? {}).some((key) => key.startsWith('form-'))) {
    throw invalid()
  }
  const check = async (state: unknown) => {
    if (form) {
      const nonce = approvalNonce
      approvalNonce = undefined
      return nonce
    }
    const { scope, call } = bound()
    return approvals.check(scope, call, state)
  }
  const approve = unasked ? approvedUnasked : mcpApproval({ inputResponses, requestState, check })
  const askApproval = (approval: ApprovalRequest) => approvalAsked(approval, capabilities, () => {
    const { scope, call } = bound()
    return form && forms ? forms.ask(scope, call, form) : approvals.ask(scope, call)
  }, locale)
  const askForm = async ({ message, requestedSchema, state }: ToolForm) => {
    if (!canAsk) throw badRequest('forms-unsupported', text(locale)('noForms'))
    if (!forms) throw new Error('MCP tool forms require mcpApprovals')
    const { scope, call } = bound()
    const asked = await forms.ask(scope, call, { state })
    return inputRequired({
      inputRequests: { [formKey(asked.nonce)]: inputRequired.elicit({ message, requestedSchema }) },
      requestState: asked.state,
    })
  }
  // An approval carries the original reply, even if the tool edits its copy.
  return { approve, canAsk, formAnswer: form && structuredClone(form.answer), askApproval, askForm }
}

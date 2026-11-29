import type { AssistantCardPart, AssistantTone } from '@protobase/schema'

export type ApprovalRequest = {
  title: string
  body?: string
  /** Monospace text, such as the statement that runs on approval. */
  code?: string
  fields?: Array<{ label: string; value: string }>
  tone?: AssistantTone
  badge?: string
  approveLabel?: string
  rejectLabel?: string
  /** An answer after it counts as `expired`. Default 10 minutes. */
  timeoutMs?: number
}

export type ApprovalAnswer = 'approved' | 'rejected' | 'expired'

/**
 * Thrown by `ToolContext.approve` while the user has not answered: the dock shows the request as a card and the turn
 * stops, MCP asks the client. Either way the tool runs again from the start once the user answered, and `approve` then
 * returns the answer, so a tool calls it once, before it changes anything.
 */
export class ApprovalNeeded extends Error {
  constructor(readonly request: ApprovalRequest) {
    super('The user has not answered the approval yet')
  }
}

/** How a card ended: answered, or closed without an answer by a new message or a server that stopped mid-call. */
export type CardEnd = ApprovalAnswer | 'declined' | 'interrupted'

const notes: Record<CardEnd, string> = {
  approved: 'Approved.',
  rejected: 'Rejected. Nothing ran.',
  expired: 'Not answered in time. Nothing ran.',
  declined: 'Not answered before the next message. Nothing ran.',
  interrupted: 'Answered, but the server stopped before the result was saved.',
}

/** The card of `request`, with Approve and Reject buttons. */
export const approvalCard = (request: ApprovalRequest): AssistantCardPart => ({
  type: 'card',
  id: crypto.randomUUID(),
  title: request.title,
  tone: request.tone ?? 'warning',
  ...(request.badge && { badge: request.badge }),
  ...(request.body && { body: request.body }),
  ...(request.code && { code: request.code }),
  ...(request.fields && { fields: request.fields }),
  actions: [{ id: 'approve', label: request.approveLabel ?? 'Approve', style: 'primary' }, { id: 'reject', label: request.rejectLabel ?? 'Reject' }],
})

/** The card once it ended: without its buttons, saying how it ended. */
export const endedCard = ({ actions: _actions, ...card }: AssistantCardPart, end: CardEnd): AssistantCardPart => ({ ...card, note: notes[end] })

/** The answer a click on button `actionId` gives at `now`: `expired` past `expiresAt`, none for a button the card lacks. */
export const clickedAnswer = (actionId: string, expiresAt: string, now: Date): ApprovalAnswer | undefined => {
  if (actionId !== 'approve' && actionId !== 'reject') return
  if (now.getTime() >= Date.parse(expiresAt)) return 'expired'
  return actionId === 'approve' ? 'approved' : 'rejected'
}

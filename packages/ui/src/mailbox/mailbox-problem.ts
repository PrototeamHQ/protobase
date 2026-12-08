import { isApiError } from '@protobase/client'
import { text } from './messages'

/**
 * Why a message could not go out from the person's own mailbox, and the mail provider at fault when the server names
 * one: `not_configured` when the server cannot link any of the app's mailboxes, so there is nothing to connect.
 */
export type MailboxProblem = { code: 'not_linked' | 'link_expired' | 'not_configured'; provider?: string }

const codes = new Map<string, MailboxProblem['code']>([
  ['personal-mail-not-linked', 'not_linked'],
  ['personal-mail-link-expired', 'link_expired'],
  ['personal-mail-not-configured', 'not_configured'],
])

/** The mailbox problem a failed call answered with, as the server's personal mail reports it; none for any other failure. */
export const mailboxProblem = (error: unknown): MailboxProblem | undefined => {
  if (!isApiError(error)) return
  const code = codes.get(error.slug)
  if (!code) return
  const { provider } = error.problem
  return { code, ...(typeof provider === 'string' && { provider }) }
}

/** The failure's text in the reader's language, for a mailbox problem no connect button answers; none for any other failure. */
export const mailboxProblemText = (error: unknown) => (mailboxProblem(error)?.code === 'not_configured' ? text('notConfigured') : undefined)

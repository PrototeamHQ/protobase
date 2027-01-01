import { ownSignInUser } from '../notifications/caller'
import type { PersonalMail } from '../personal-mail/personal-mailer'
import type { Session } from '../types'

const purpose = 'send mail from their own mailbox'

const organizationOf = (session: Session) => session.organization?.id ?? (session.tenant !== undefined ? String(session.tenant) : undefined)

/**
 * The caller's own mailbox: mail goes out from it, and its senders are read, only for someone signed in as themselves,
 * scoped to their active organization. Staff signed in as them, an outside app acting for them and a visitor are
 * refused with a 403 problem, sending nothing.
 */
export const ownMailbox = (session: Session, personalMailer: (userId: string, organizationId?: string | null) => PersonalMail): PersonalMail => {
  const organizationId = organizationOf(session)
  return {
    send: async (message) => personalMailer(ownSignInUser(session, purpose), organizationId).send(message),
    sender: async (from) => personalMailer(ownSignInUser(session, purpose), organizationId).sender(from),
    senders: async () => personalMailer(ownSignInUser(session, purpose), organizationId).senders(),
    refresh: async () => personalMailer(ownSignInUser(session, purpose), organizationId).refresh(),
  }
}

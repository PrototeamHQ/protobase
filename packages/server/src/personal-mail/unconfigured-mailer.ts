import { PersonalMailError } from './personal-mail-error'
import type { PersonalMail } from './personal-mailer'

/**
 * Mail from someone's own mailbox while personal mail is on with no provider to link (`personalMail: []`): sending and
 * reading the senders reject with a `PersonalMailError` of `not_configured`, and nothing is sent. A refresh lists
 * nothing, as no mailbox can be connected.
 */
export const unconfiguredMailer = (): PersonalMail => {
  const refuse = () => Promise.reject(new PersonalMailError('not_configured'))
  return { send: refuse, sender: refuse, senders: refuse, refresh: async () => [] }
}

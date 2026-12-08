import { PersonalMailError } from './personal-mail-error'
import type { PersonalMail } from './personal-mailer'
import type { PersonalMailProvider } from './personal-mail-provider'

/**
 * Mail from someone's own mailbox on a server where none of the app's mail providers can be linked, as their sign-in
 * providers are not set up there (see `resolvePersonalMail`): sending and reading the senders reject with a
 * `PersonalMailError` of `not_configured` naming the first of `providers`, and nothing is sent. A refresh lists nothing,
 * as no mailbox can be connected.
 */
export const unconfiguredMailer = (providers: PersonalMailProvider[]): PersonalMail => {
  const refuse = () => Promise.reject(new PersonalMailError('not_configured', providers[0]?.id))
  return { send: refuse, sender: refuse, senders: refuse, refresh: async () => [] }
}

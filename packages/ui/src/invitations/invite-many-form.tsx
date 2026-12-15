import { useState, type ReactNode } from 'react'
import { SectionError } from '../account/account-section'
import { useAction } from '../organizations/use-action'
import { Button } from '../primitives/button'
import { Textarea } from '../primitives/textarea'
import { InviteResults, type InviteManyResult } from './invite-results'
import { text } from './messages'
import { parseAddresses } from './parse-addresses'

export type InviteManyFormProps = {
  /** Sends one invitation per address, with the roles the form's controls hold, in one call. */
  onInvite: (emails: string[]) => Promise<InviteManyResult>
  /** Controls on the line of Invite, such as a role to choose. */
  beside?: ReactNode
  /** The lines under the addresses, such as the roles to give. */
  children?: ReactNode
  /** Keeps Invite off while the controls do not say enough yet, such as no role chosen. */
  incomplete?: boolean
}

/**
 * Inviting several addresses at once: typed or pasted with commas, spaces or new lines, the controls for what the
 * invitations give, and Invite. Afterwards each address says whether it was invited, with its link when the app cannot
 * email it, and the box keeps the refused ones to correct and send again.
 */
export const InviteManyForm = ({ onInvite, beside, children, incomplete = false }: InviteManyFormProps) => {
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<InviteManyResult>()
  const { busy, error, run } = useAction()
  const addresses = parseAddresses(typed)
  const invite = () =>
    run(async () => {
      const sent = await onInvite(addresses)
      setResult(sent)
      setTyped(sent.failed.map((failed) => failed.email).join('\n'))
    })
  return (
    <div>
      <SectionError message={error} />
      <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void invite() }}>
        <Textarea aria-label={text('emails')} placeholder={text('emailsPlaceholder')} rows={2} value={typed} onChange={(event) => setTyped(event.target.value)} />
        {children}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {beside}
          <Button type="submit" variant="primary" loading={busy} disabled={addresses.length === 0 || incomplete} className="sm:ml-auto">
            {addresses.length > 1 ? text('inviteCount', { count: addresses.length }) : text('invite')}
          </Button>
        </div>
      </form>
      {result && <InviteResults result={result} />}
    </div>
  )
}

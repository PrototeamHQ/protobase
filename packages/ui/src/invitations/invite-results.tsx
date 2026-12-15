import { Check, X } from 'lucide-react'
import { LinkNotice } from './link-notice'
import { text } from './messages'

/** What inviting several addresses did: each address invited, with its link when the app cannot email it, and each refused, with why. */
export type InviteManyResult = { invited: { email: string; link?: string }[]; failed: { email: string; message: string }[] }

/** One line per address of the last send: invited, or refused with the server's reason. */
export const InviteResults = ({ result }: { result: InviteManyResult }) => (
  <ul aria-label={text('results')} className="mt-3 flex flex-col gap-2">
    {result.failed.map(({ email, message }) => (
      <li key={email} className="flex items-start gap-2">
        <X aria-hidden className="mt-0.5 size-4 shrink-0 text-danger-text" />
        <span className="min-w-0 break-words">{text.rich('refused', { email: <span className="font-medium">{email}</span>, reason: message })}</span>
      </li>
    ))}
    {result.invited.map(({ email, link }) => (
      <li key={email} className="flex flex-col">
        <span className="flex items-start gap-2">
          <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success-text" />
          <span className="min-w-0 break-words">{text.rich('invited', { email: <span className="font-medium">{email}</span> })}</span>
        </span>
        <LinkNotice link={link} />
      </li>
    ))}
  </ul>
)

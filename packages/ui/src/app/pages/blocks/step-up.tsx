import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { StepUpProps } from '@protobase/layout'
import { useClient } from '../../../data/api-provider'
import { ConfirmSignIn } from '../../confirm-sign-in'
import { text } from '../../confirm-sign-in-messages'
import { propsOf, type BlockProps } from './block-props'

// How long a confirmation holds, and when it stops, from when the sign-in last proved a passkey or a second step
const holdsUntil = (at: string | null | undefined, minutes: number) => (at ? new Date(at).getTime() + minutes * 60_000 : undefined)

/**
 * A `StepUp` block: what it holds, inert under the confirmation `ConfirmSignIn` asks for until the person confirmed it's
 * them in the last `minutes`, then usable under a line that says for how long. It reads when they last did as it
 * draws, again once they confirm, and asks again once that is too long ago, with no reload.
 */
export const StepUpBlock = ({ node, children, className }: BlockProps) => {
  const { minutes = 15, title, why, confirmed: confirmedText, place, words, look, resend, byEmail, rereads } = propsOf<StepUpProps>(node)
  const client = useClient()
  const strong = useQuery({ queryKey: ['strong-sign-in'], queryFn: () => client.strongSignInAt(), retry: false, ...(rereads !== undefined && { refetchInterval: rereads * 1000 }) })
  const until = holdsUntil(strong.data, minutes)
  const [now, setNow] = useState(() => Date.now())
  // Asks again the moment the confirmation runs out
  useEffect(() => {
    if (until === undefined || until <= now) return
    const timer = setTimeout(() => setNow(Date.now()), until - now)
    return () => clearTimeout(timer)
  }, [until, now])
  if (strong.isPending) return null
  const confirmed = until !== undefined && until > now
  const asked = confirmed ? (
    <p className="text-muted-foreground">{confirmedText === undefined ? text('confirmedFor', { minutes }) : confirmedText.replaceAll('{minutes}', String(minutes))}</p>
  ) : (
    <ConfirmSignIn
      minutes={minutes}
      purpose="following"
      {...(title !== undefined && { title })}
      {...(why !== undefined && { why: why.replaceAll('{minutes}', String(minutes)) })}
      {...(words !== undefined && { words })}
      {...(look && { look })}
      {...(resend && { resend })}
      {...(byEmail !== undefined && { byEmail })}
      {...(rereads !== undefined && { rereadMs: rereads * 1000 })}
      onConfirmed={() => {
        setNow(Date.now())
        void strong.refetch()
      }}
    />
  )
  return (
    <div className={className ?? 'flex flex-col gap-3'}>
      {place !== 'after' && asked}
      {/* Shown either way, so the person sees what they confirm for; usable once they did */}
      <div inert={!confirmed} className={confirmed ? 'flex flex-col gap-3' : 'flex flex-col gap-3 opacity-60'}>
        {children}
      </div>
      {place === 'after' && asked}
    </div>
  )
}

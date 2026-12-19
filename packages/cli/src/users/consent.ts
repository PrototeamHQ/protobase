import type { AnalyticsConsent } from '@protobase/server'

/** What `users consent` records: the user, whether consent is `given` or `withdrawn`, where, and when (an ISO time). */
export type ConsentOptions = { email: string; state: string; source: string; at?: string }

type Recorded = { email: string; given: boolean; at: string; source: string }

const states: Record<string, boolean> = { given: true, withdrawn: false }

const parseAt = (at: string) => {
  const time = new Date(at)
  if (Number.isNaN(time.getTime())) throw new Error(`"${at}" is not a time; use an ISO time such as 2026-12-01T09:30:00Z`)
  return time
}

/** `users consent`: records a user's consent to analytics as the deployment got it, through `set` (`setAnalyticsConsent`). */
export const consentCommand = async (set: (consent: AnalyticsConsent) => Promise<Recorded>, options: ConsentOptions, out: (text: string) => void) => {
  const given = states[options.state]
  if (given === undefined) throw new Error(`"${options.state}" is not a consent state; use given or withdrawn`)
  const at = options.at === undefined ? undefined : parseAt(options.at)
  const recorded = await set({ email: options.email, given, source: options.source, ...(at && { at }) })
  out(`${recorded.email}: analytics consent ${recorded.given ? 'given' : 'withdrawn'} at ${recorded.at}, ${recorded.source}\n`)
}

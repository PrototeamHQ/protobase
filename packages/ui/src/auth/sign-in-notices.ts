import { useEffect, useState } from 'react'
import { AuthError, type SignInStatus } from '@protobase/client'
import { evaluateCondition, parseCondition, scopeValue } from '@protobase/layout'

type Notice = NonNullable<SignInStatus['notices']>[number]

/** Whether a notice shows for what the page's reads answered: one without `when` always, one with it once it holds. */
export const noticeShows = (notice: Notice, data: Readonly<Record<string, unknown>>) => {
  if (notice.when === undefined) return true
  const parsed = parseCondition(notice.when)
  if (!parsed.ok) return false
  const scope = { stack: [], data }
  return evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, scopeValue(scope, path)])))
}

/**
 * The sign-in page's notices that show: each read of `signIn.data` made once, without a session, and a notice whose
 * `when` reads one shown only once it answered so; a read that fails holds nothing, so what reads it does not show.
 */
export const useSignInNotices = (options: SignInStatus, read: (path: string, query?: Record<string, string>) => Promise<unknown>) => {
  const [data, setData] = useState<Readonly<Record<string, unknown>>>({})
  const reads = JSON.stringify(options.data ?? {})
  useEffect(() => {
    let current = true
    for (const [name, { path, query }] of Object.entries(options.data ?? {})) {
      // A read the server refuses, or that never reached it, holds nothing, as a shell read's does; anything else is a bug
      read(path, query).then(
        (answer) => current && setData((held) => ({ ...held, [name]: answer })),
        (error: unknown) => {
          if (error instanceof AuthError || error instanceof TypeError) return
          throw error
        },
      )
    }
    return () => {
      current = false
    }
    // The reads by their text, so the same ones read once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reads])
  return (options.notices ?? []).filter((notice) => noticeShows(notice, data))
}

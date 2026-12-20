import { useEffect, useState } from 'react'
import { useSignInReturn } from '../auth/sign-in-return'
import { useRouter } from './router'

/** Whether the page at `here` leaves for it: no route of the app holds it, and signing in just came back to it. */
export const leavesForServerPath = ({ held, returned, here }: { held: boolean; returned: string | undefined; here: string }) => !held && returned === here

/**
 * Whether the page leaves for the path signing in just came back to, which `held` says no route of the app holds,
 * such as an identity provider's page on the server that sent the person to sign in: it loads that path in full, in
 * place of this entry in the tab's history. Only the path the sign-in route's `next` named, which is always one of
 * this origin's, and only once: a path someone opens another way shows the app's not-found page.
 */
export const useLeaveForServerPath = (held: boolean) => {
  const { path, params, basePath } = useRouter()
  const returned = useSignInReturn()?.path
  const here = params.size > 0 ? `${path}?${params}` : path
  const [leaving] = useState(() => leavesForServerPath({ held, returned, here }))
  useEffect(() => {
    if (leaving) window.location.replace(`${basePath}${here}`)
    // The path is the one it marked on its first draw
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving])
  return leaving
}

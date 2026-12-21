import { useEffect, useState } from 'react'
import { useSignInReturn } from '../auth/sign-in-return'
import { useRouter } from './router'

// A path with its query in one form, as the router writes it, so `scope=openid%20profile` and the router's
// `scope=openid+profile`, or `?flag` and `?flag=`, are one path
const parsedPath = (text: string) => {
  const at = text.indexOf('?')
  if (at === -1) return text
  const query = new URLSearchParams(text.slice(at + 1))
  return query.size > 0 ? `${text.slice(0, at)}?${query}` : text.slice(0, at)
}

/** Whether the page at `here` leaves for it: no route of the app holds it, and signing in just came back to it. */
export const leavesForServerPath = ({ held, returned, here }: { held: boolean; returned: string | undefined; here: string }) =>
  !held && returned !== undefined && parsedPath(returned) === parsedPath(here)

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
  // It loads the path as the sign-in route's `next` named it, its query as it was written
  useEffect(() => {
    if (leaving && returned !== undefined) window.location.replace(`${basePath}${returned}`)
    // The path is the one it marked on its first draw
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving])
  return leaving
}

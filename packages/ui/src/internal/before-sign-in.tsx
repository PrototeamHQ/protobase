import { useCallback, type ReactNode } from 'react'
import { CustomBoundary } from '../app/pages/custom-boundary'
import { useRouter } from '../app/router'
import { useAuth } from '../auth/auth-provider'
import { useInternalClient } from './internal-client'

/**
 * Draws the bundled `beforeSignIn` around `children` for someone signed out or a visitor; signed in, or with none
 * bundled, `children` alone. One that throws leaves `children` as they are without it.
 */
export const InternalBeforeSignIn = ({ children }: { children: ReactNode }) => {
  const { beforeSignIn: Around } = useInternalClient()
  const { state, adoptSession } = useAuth()
  const { path, params, navigate } = useRouter()
  const removeParams = useCallback(
    (names: string[]) => {
      const kept = new URLSearchParams(params)
      for (const name of names) kept.delete(name)
      navigate(kept.size > 0 ? `${path}?${kept}` : path, { replace: true })
    },
    [path, params, navigate],
  )
  if (!Around || (state.kind !== 'signed-out' && state.kind !== 'visitor')) return children
  return (
    <CustomBoundary name="beforeSignIn" fallback={children}>
      <Around signedIn={adoptSession} params={params} removeParams={removeParams}>
        {children}
      </Around>
    </CustomBoundary>
  )
}

import { useCallback, useEffect, useRef } from 'react'
import { useGuardedParams } from '../guarded-params'
import { useRouter } from '../router'

/**
 * Asks before leaving the page while held, as input would be lost, and before a reload: `hold` from the moment a send
 * starts, `free` before the form goes on, so its own go is no leave to ask about. Unlike a guard of state, it is freed at
 * once, not after the next render. Unmounting frees it.
 */
export const useLeaveHold = () => {
  const { registerGuard, reloadConfirmed } = useRouter()
  const params = useGuardedParams()
  const release = useRef<() => void>(undefined)
  const free = useCallback(() => release.current?.(), [])
  const hold = useCallback(() => {
    release.current?.()
    const unguard = registerGuard('input-lost', params)
    const warn = (event: BeforeUnloadEvent) => {
      if (!reloadConfirmed()) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    release.current = () => {
      unguard()
      window.removeEventListener('beforeunload', warn)
      release.current = undefined
    }
  }, [registerGuard, params, reloadConfirmed])
  useEffect(() => free, [free])
  return { hold, free }
}

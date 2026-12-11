import { useEffect, useState } from 'react'

/**
 * Whether the page's tab has been hidden for `ms` milliseconds, until it shows again; always false without `ms`. A page
 * stops following what it does not show then, and reads it again when it comes back.
 */
export const useHiddenFor = (ms: number | undefined) => {
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (ms === undefined || typeof document === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      clearTimeout(timer)
      if (document.visibilityState === 'hidden') timer = setTimeout(() => setAway(true), ms)
      else setAway(false)
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [ms])
  return away
}

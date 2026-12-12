import { useEffect, useState } from 'react'

/** What `watchHidden` reads of the page: the document's visibility and its change event. */
export type VisibilitySource = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>

/**
 * Tells `onChange` whether the page has been hidden for `ms` milliseconds: true once it has, false as soon as it shows
 * again. Ends with the returned function.
 */
export const watchHidden = (source: VisibilitySource, ms: number, onChange: (away: boolean) => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const check = () => {
    clearTimeout(timer)
    if (source.visibilityState === 'hidden') timer = setTimeout(() => onChange(true), ms)
    else onChange(false)
  }
  check()
  source.addEventListener('visibilitychange', check)
  return () => {
    clearTimeout(timer)
    source.removeEventListener('visibilitychange', check)
  }
}

/**
 * Whether the page's tab has been hidden for `ms` milliseconds, until it shows again; always false without `ms`. A page
 * stops following what it does not show then, and reads it again when it comes back.
 */
export const useHiddenFor = (ms: number | undefined) => {
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (ms === undefined || typeof document === 'undefined') return
    return watchHidden(document, ms, setAway)
  }, [ms])
  return away
}

import { useEffect, useLayoutEffect } from 'react'
import { useAuth } from '../auth/auth-provider'
import { originFor, type TrailFromHere } from './page-origin'
import { useRouter } from './router'

/**
 * The trail to the page this one was opened from, when `reader` opened it; what anyone else left in the tab is erased,
 * and everything when who reads could not be found out (`unreadable`), as after a switch of organization that is not
 * confirmed.
 */
export const useOpenedFrom = (reader: string | undefined, unreadable: boolean) => {
  const { origin, keepOriginsOf } = useRouter()
  useEffect(() => {
    if (unreadable) keepOriginsOf(undefined)
    else if (reader !== undefined) keepOriginsOf(reader)
  }, [reader, unreadable, keepOriginsOf])
  return originFor(origin, reader)
}

/** Names the page shown and who reads it, so that a page opened from it leads back here. */
export const useTrailFromHere = (here: TrailFromHere) => {
  const { nameTrail } = useRouter()
  useLayoutEffect(() => {
    nameTrail(here)
    return () => nameTrail(undefined)
  })
}

/** Erases every stored trail once nobody is signed in any more, however that came about. */
export const SignedOutOrigins = () => {
  const { state } = useAuth()
  const { keepOriginsOf } = useRouter()
  // While the session is read, or the server cannot be asked, the person may still be signed in; a visitor is a reader
  const signedOut = state.kind !== 'loading' && state.kind !== 'error' && state.kind !== 'signed-in' && state.kind !== 'visitor'
  useEffect(() => {
    if (signedOut) keepOriginsOf(undefined)
  }, [signedOut, keepOriginsOf])
  return null
}

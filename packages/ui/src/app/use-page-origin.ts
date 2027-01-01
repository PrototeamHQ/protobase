import { useEffect, useLayoutEffect } from 'react'
import { originFor, type TrailFromHere } from './page-origin'
import { useRouter } from './router'

/** The trail to the page this one was opened from, when `reader` opened it; one someone else left is erased, never shown. */
export const useOpenedFrom = (reader: string | undefined) => {
  const { origin, forgetOrigin } = useRouter()
  const foreign = origin !== undefined && reader !== undefined && origin.reader !== reader
  useEffect(() => {
    if (foreign) forgetOrigin()
  }, [foreign, forgetOrigin])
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

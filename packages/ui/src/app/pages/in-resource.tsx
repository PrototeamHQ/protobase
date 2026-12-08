import { createContext, useContext, type ReactNode } from 'react'
import type { SourceRef } from '@protobase/client'
import type { ReaderTexts } from '@protobase/layout'
import { AppTexts, useAppTexts } from './app-texts'

/** Where a resource comes from: the source the app draws it from, `undefined` for one of its own, and the texts it reads. */
export type ResourceOrigin = { source: SourceRef | undefined; texts: ReaderTexts | undefined }

/** Each resource's origin, from `MetaGate` (see `sourceRouting` and `textsRouting`). */
export const ResourceOriginContext = createContext<((resource: string) => ResourceOrigin) | undefined>(undefined)

const ContentSource = createContext<SourceRef | undefined>(undefined)

/** The source of the resource whose content is drawn around it; `undefined` in the app's own. */
export const useContentSource = () => useContext(ContentSource)

/**
 * Draws what is below it as content of `resource`: for a resource the app draws from a source it reads only that
 * source's texts and leads nowhere out of the source (see `leadsOutOfSource`); for one of the app's own it reads only the
 * app's texts. Outside `MetaGate` it keeps the texts around it.
 */
export const InResource = ({ resource, children }: { resource: string; children: ReactNode }) => {
  const around = useAppTexts()
  const originOf = useContext(ResourceOriginContext)
  const origin = originOf?.(resource)
  return (
    <AppTexts.Provider value={origin ? origin.texts : around}>
      <ContentSource.Provider value={origin?.source}>{children}</ContentSource.Provider>
    </AppTexts.Provider>
  )
}

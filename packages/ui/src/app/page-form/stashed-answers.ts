import { createContext, useContext } from 'react'

// A page form's answers kept in the tab's session storage while the person is away at another site, such as a code
// host's install page a blocked popup leads to, so they come back as they stood without going into the page's address

const keyOf = (path: string) => `protobase:form-answers:${path}`

/** Keeps `values`, a page form's answers but its secrets, for the page at `path`. */
export const stashAnswers = (path: string, values: Readonly<Record<string, unknown>>) => sessionStorage.setItem(keyOf(path), JSON.stringify(values))

/** The answers kept for the page at `path`, which it takes back once: nothing when none were kept or they are no object. */
export const takeStashedAnswers = (path: string): Record<string, unknown> | undefined => {
  const text = sessionStorage.getItem(keyOf(path))
  if (text === null) return
  sessionStorage.removeItem(keyOf(path))
  const parsed: unknown = JSON.parse(text)
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined
}

/** The page a page form sits on and its secret inputs, which a block that leaves the page keeps the answers but for. */
export type StashPlace = { path: string; secrets: ReadonlySet<string> }

const StashContext = createContext<StashPlace | undefined>(undefined)

export const StashProvider = StashContext.Provider

/** Where the page form around a block keeps its answers, when the block sits in one. */
export const useStashPlace = () => useContext(StashContext)

import { createContext, useContext } from 'react'
import { guarded } from '../../lib/guarded'

// A page form's answers kept in the tab's session storage while the person is away at another site, such as a code
// host's install page a blocked popup leads to, so they come back as they stood without going into the page's address

// By the page and the form's own place on it (`formPlace`), so of two forms on a page each takes back its own
const keyOf = (path: string, at: string) => `protobase:form-answers:${path}#${at}`

/**
 * Where a form sits, as its stash knows it: its place in its tree, the section of the page its tree is, what it calls
 * or creates, the record around it, and the person signed in, so the next person in the tab, or the
 * same form on another record, takes back none of it.
 */
export const formPlace = ({ at, section, form, record, user }: { at: string; section?: string; form: string; record?: string; user?: string }) => [at, section ?? '', form, record ?? '', user ?? ''].join('|')

/** Keeps `values`, a page form's answers but its secrets, for the form at `at` of the page at `path`. */
export const stashAnswers = (path: string, at: string, values: Readonly<Record<string, unknown>>) => guarded(() => sessionStorage.setItem(keyOf(path, at), JSON.stringify(values)), undefined)

/** The answers kept for the form at `at` of the page at `path`, which it takes back once: nothing when none were kept or they are no object. */
export const takeStashedAnswers = (path: string, at: string): Record<string, unknown> | undefined => {
  const text = guarded(() => sessionStorage.getItem(keyOf(path, at)), null)
  if (text === null) return
  guarded(() => sessionStorage.removeItem(keyOf(path, at)), undefined)
  const parsed: unknown = JSON.parse(text)
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined
}

const StashSectionContext = createContext<string | undefined>(undefined)

/** Around one of a page's several trees: which one it is, so the same form in two of them keeps its own answers. */
export const StashSectionProvider = StashSectionContext.Provider

/** Which of a page's trees a form sits in, where it has several. */
export const useStashSection = () => useContext(StashSectionContext)

/** The page a page form sits on, its place in the page's tree and its secret inputs, which a block that leaves the page keeps the answers but for. */
export type StashPlace = { path: string; at: string; secrets: ReadonlySet<string> }

const StashContext = createContext<StashPlace | undefined>(undefined)

export const StashProvider = StashContext.Provider

/** Where the page form around a block keeps its answers, when the block sits in one. */
export const useStashPlace = () => useContext(StashContext)

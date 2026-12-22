import { createContext, useContext } from 'react'
import type { FieldChangeRule, ResourceModel } from '@protobase/schema'

/**
 * Where a field's change rules write: the record a form or a list cell edits, and how it takes several of its fields
 * at once, each as its editor's draft holds it, for `rule`. One that saves them at once, as a list cell does, runs the
 * rule's calls and go step once saved (`useFollowRule`); one that keeps them for a later Save, as a form does, runs none.
 * `held` says a change before this one still saves, or the page still reads again after it: no rule is judged then.
 */
export type ChangeHost = {
  model: ResourceModel
  record: Readonly<Record<string, unknown>>
  write: (drafts: Readonly<Record<string, unknown>>, rule: FieldChangeRule) => Promise<void> | void
  held?: () => boolean
}

const ChangeHostContext = createContext<ChangeHost | undefined>(undefined)

export const ChangeHostProvider = ChangeHostContext.Provider

/** The record the field editors around it change, or `undefined` where nothing applies change rules, such as a create form. */
export const useChangeHost = () => useContext(ChangeHostContext)

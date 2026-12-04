import type { LookupPick, LookupRead } from './lookup-read'
import { compilePick } from './pick-lookup'
import { readConditions } from './read-conditions'

/**
 * How a read reads a lookup field, with the conditions the caller's scope on the linked resource keeps to, and with
 * `pick` how it picks one of many, compiled.
 */
export const lookupRead = ({ pick, ...read }: Omit<LookupRead, 'conditions' | 'pick'> & { pick?: LookupPick }): LookupRead => {
  const conditions = readConditions(read.model, read.scope)
  return { ...read, conditions, ...(pick && { pick: compilePick(read.model, read.link, conditions, pick) }) }
}

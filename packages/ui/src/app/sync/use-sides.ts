import { useState } from 'react'
import type { SyncItem } from '@protobase/client'

export type Side = 'mine' | 'theirs'

/**
 * Whose value the form shows of each change that waits for its author: theirs, or the other system's. It is only what
 * is shown, so switching back brings theirs again, and Save applies it. A side belongs to one change of the field: a
 * later one starts at its author's again.
 */
export const useSides = (items: ReadonlyMap<string, SyncItem>) => {
  const [theirs, setTheirs] = useState<Readonly<Record<string, string>>>({})
  const sideOf = (name: string): Side => (theirs[name] !== undefined && theirs[name] === items.get(name)?.changed_at ? 'theirs' : 'mine')
  const choose = (name: string, side: Side) =>
    setTheirs(({ [name]: _, ...others }) => (side === 'theirs' ? { ...others, [name]: items.get(name)!.changed_at } : others))
  return { sideOf, choose, reset: () => setTheirs({}) }
}

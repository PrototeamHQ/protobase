import type { ResourceModel } from '@protobase/schema'
import { draftValues } from './blocks/connect-window'

// A create page that keeps its answers in its address (`keepAnswers`) writes there what the person gave, as the address
// a link to the form would hold, so a reload starts from it: never what a default filled in, which follows the form.

/** How many records the form makes, under the name its `CreateCount` gives it. */
export type KeptCount = { name: string; value: number }

/**
 * The address's values of a form that keeps its answers: each field `given`, as text, but empty ones, objects and
 * sensitive fields, and how many it makes when that is more than one.
 */
export const keptAnswers = (model: ResourceModel, given: ReadonlySet<string>, values: Readonly<Record<string, unknown>>, count?: KeptCount): Record<string, string> => ({
  ...draftValues(model, Object.fromEntries(Object.entries(values).filter(([name]) => given.has(name)))),
  ...(count && count.value > 1 && { [count.name]: String(count.value) }),
})

/** The query text of an address's values, to tell two apart. */
export const valuesText = (values: Readonly<Record<string, string>> | undefined) => new URLSearchParams(values ?? {}).toString()

import { evaluateCondition, parseCondition } from '@protobase/layout'
import type { DialogButton, FlowStep } from '@protobase/schema'

/** A step a button runs before the next dialog: a call, or a switch of the session's organization. */
export type CallStep = Extract<FlowStep, { call: string }> | Extract<FlowStep, { switchOrganization: string }>

export type GoStep = Extract<FlowStep, { go: unknown }>

/** What the dialogs of a flow answered so far: their inputs' values and their reads' answers, by name. */
export type FlowAnswers = { form: Record<string, unknown>; data: Record<string, unknown> }

/**
 * What a flow does at one dialog's button: the calls from the last dialog's button on, up to the next dialog; and the
 * buttons beside it, which run calls of their own and leave the dialog open.
 */
export type FlowPart = { dialog: string; calls: CallStep[]; buttons: DialogButton[]; when?: string }

/**
 * A flow cut at its dialogs: the calls before the first dialog, which run as its button is pressed, and each dialog with
 * the calls its button runs, and the go step that ends it, after the last calls. A flow that opens no dialog is its
 * leading calls alone.
 */
export const flowParts = (steps: readonly FlowStep[]): { lead: CallStep[]; parts: FlowPart[]; go?: GoStep } => {
  const lead: CallStep[] = []
  const parts: FlowPart[] = []
  let go: GoStep | undefined
  for (const step of steps) {
    if ('dialog' in step) parts.push({ dialog: step.dialog, calls: [], buttons: step.buttons ?? [], ...(step.when !== undefined && { when: step.when }) })
    else if ('go' in step) go = step
    else (parts.at(-1)?.calls ?? lead).push(step)
  }
  return { lead, parts, ...(go && { go }) }
}

/**
 * A function read's cache key: `api` names the API that answers (`useFunctionApi`), as an app and a source may both
 * have a function by one name; reads of one function with one query share their answer wherever they sit.
 */
export const functionReadKey = (api: string, name: string, query: Record<string, string>) => ['function', api, name, query] as const

/**
 * A function read's query as text: a slot without a value leaves its parameter out, another value is its text, a list
 * or object as JSON.
 */
export const queryText = (query: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(query).flatMap(([name, value]): Array<[string, string]> => (value === undefined || value === null ? [] : [[name, typeof value === 'object' ? JSON.stringify(value) : String(value)]])))

/**
 * Whether a step's `when` holds on what came before it, each path read by `lookup`: the record, the dialogs' inputs as
 * `@form.<input>` and the answers as `@data.<name>.<key>`; a step without one always runs.
 */
export const holdsOn = (when: string | undefined, lookup: (path: string) => unknown) => {
  if (when === undefined) return true
  const parsed = parseCondition(when)
  return parsed.ok && evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, lookup(path)])))
}

/** How a flow reads a path where a record may be around it: `@form`, `@data` and the like as they are, a bare name on the record. */
export const flowPath = (path: string) => (path.startsWith('@') ? path : `@root.${path}`)

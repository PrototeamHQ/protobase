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
export type FlowPart = { dialog: string; calls: CallStep[]; buttons: DialogButton[] }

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
    if ('dialog' in step) parts.push({ dialog: step.dialog, calls: [], buttons: step.buttons ?? [] })
    else if ('go' in step) go = step
    else (parts.at(-1)?.calls ?? lead).push(step)
  }
  return { lead, parts, ...(go && { go }) }
}

/**
 * A function read's cache key: the resource it reads for names the API that answers, as an app and a source may both
 * have a function by one name.
 */
export const functionReadKey = (resource: string, name: string, query: Record<string, string>) => ['function', resource, name, query] as const

/**
 * A function read's query as text: a slot without a value leaves its parameter out, another value is its text, a list
 * or object as JSON.
 */
export const queryText = (query: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(query).flatMap(([name, value]): Array<[string, string]> => (value === undefined || value === null ? [] : [[name, typeof value === 'object' ? JSON.stringify(value) : String(value)]])))

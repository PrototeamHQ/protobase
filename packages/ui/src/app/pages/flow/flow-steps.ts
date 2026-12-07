import type { FlowStep } from '@protobase/schema'

export type CallStep = Extract<FlowStep, { call: string }>

/** What the dialogs of a flow answered so far: their inputs' values and their reads' answers, by name. */
export type FlowAnswers = { form: Record<string, unknown>; data: Record<string, unknown> }

/** What a flow does at one dialog's button: the calls from the last dialog's button on, up to the next dialog. */
export type FlowPart = { dialog: string; calls: CallStep[] }

/**
 * A flow cut at its dialogs: each dialog with the calls its button runs, the calls before the first dialog included in
 * its part; `calls` alone for a flow that opens no dialog, which runs as soon as its button is pressed.
 */
export const flowParts = (steps: readonly FlowStep[]): { parts: FlowPart[]; calls: CallStep[] } => {
  const parts: FlowPart[] = []
  const before: CallStep[] = []
  for (const step of steps) {
    if ('dialog' in step) parts.push({ dialog: step.dialog, calls: parts.length === 0 ? [...before] : [] })
    else (parts.at(-1)?.calls ?? before).push(step)
  }
  return { parts, calls: parts.length === 0 ? before : [] }
}

/**
 * A function read's query as text: a slot without a value leaves its parameter out, another value is its text, a list
 * or object as JSON.
 */
export const queryText = (query: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(query).flatMap(([name, value]): Array<[string, string]> => (value === undefined || value === null ? [] : [[name, typeof value === 'object' ? JSON.stringify(value) : String(value)]])))

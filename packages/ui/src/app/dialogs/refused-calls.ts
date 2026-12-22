import type { CallStep, FlowAnswers } from './flow-steps'

// A dialog's calls that a strong sign-in stopped go on from the refused call once the person confirmed it's them, so the
// calls before it, which went through, run once: the runner marks the refusal with how far it got, and the dialog, asked
// again, takes it from there.

/** How far a dialog's calls got when the server refused one: what they answered so far, and the calls from it on. */
export type RefusedAt = { reached: FlowAnswers; rest: CallStep[] }

const marks = new WeakMap<object, RefusedAt>()

/** Marks `error`, a refusal of one of a dialog's calls for want of a strong sign-in, with how far its calls got. */
export const markRefusedAt = (error: unknown, at: RefusedAt) => {
  if (typeof error === 'object' && error !== null) marks.set(error, at)
}

/** How far a dialog's calls got when `error` refused one, none for any other failure. */
export const refusedAt = (error: unknown): RefusedAt | undefined => (typeof error === 'object' && error !== null ? marks.get(error) : undefined)

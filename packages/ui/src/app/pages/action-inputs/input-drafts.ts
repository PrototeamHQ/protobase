import type { ActionInputModel } from '@protobase/schema'
import type { Draft } from '../../create/create-values'

// The drafts of an action's inputs that keep one (`draft`), for the browser tab, by the action and the record it opens
// on, so closing its dialog and opening it again on the record keeps what was typed until the action ran.

const storageKey = (key: string, input: string) => `protobase:action-draft:${key}:${input}`

const drafted = (inputs: readonly ActionInputModel[]) => inputs.filter((input) => input.draft && input.kind === 'text')

/** The answers to start from, with the drafts kept under `key` in place of their starting values. */
export const withDrafts = (answers: Draft, inputs: readonly ActionInputModel[], key: string | undefined): Draft => {
  if (key === undefined) return answers
  const kept = drafted(inputs).flatMap((input) => {
    const text = sessionStorage.getItem(storageKey(key, input.name))
    return text === null ? [] : [[input.name, text] as const]
  })
  return { ...answers, ...Object.fromEntries(kept) }
}

/** Keeps the draft of the input `name` under `key`, when it keeps one. */
export const keepDraft = (inputs: readonly ActionInputModel[], key: string | undefined, name: string, value: unknown) => {
  if (key === undefined || !drafted(inputs).some((input) => input.name === name)) return
  sessionStorage.setItem(storageKey(key, name), typeof value === 'string' ? value : '')
}

/** Drops the drafts kept under `key`, once the action ran. */
export const clearDrafts = (inputs: readonly ActionInputModel[], key: string | undefined) => {
  if (key === undefined) return
  for (const input of drafted(inputs)) sessionStorage.removeItem(storageKey(key, input.name))
}

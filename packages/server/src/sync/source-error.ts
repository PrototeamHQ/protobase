import { plainWords } from './plain-words'

type Details = { status?: number; body?: unknown; waitMs?: number; unreachable?: boolean }

/** Why a source did not answer: it asks to `wait`, it `refused` the request as it is, or it `failed`, whatever was asked. */
export class SourceError extends Error {
  override name = 'SourceError'
  readonly status?: number
  /** What it answered: its JSON, or its text when that is none. */
  readonly body?: unknown
  /** How long it asks to wait, when it says. */
  readonly waitMs?: number
  /** Whether it gave no answer at all. */
  readonly unreachable: boolean

  constructor(readonly kind: 'wait' | 'refused' | 'failed', message: string, { status, body, waitMs, unreachable = false }: Details = {}) {
    super(plainWords(message))
    this.status = status
    this.body = body
    this.waitMs = waitMs
    this.unreachable = unreachable
  }
}

/** What an answer that is no success is about: 401 is about the credentials of every request, not this one. */
export const kindOf = (status: number) => {
  if (status === 429) return 'wait'
  return status >= 500 || status === 408 || status === 401 ? 'failed' : 'refused'
}

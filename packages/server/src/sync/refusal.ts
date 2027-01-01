import type { SyncRefused } from '@protobase/schema/internal'
import { valueAt } from './map-row'
import { runOwn } from './own-code'
import { plainWords } from './plain-words'
import { sourceBody } from './source-body'
import type { SourceError } from './source-error'
import type { Synced } from './synced'

const byStatus: Record<number, SyncRefused> = { 401: 'forbidden', 403: 'forbidden', 404: 'gone', 410: 'gone' }

export const refusalOf = ({ status }: SourceError): SyncRefused => byStatus[status ?? 0] ?? 'invalid'

const isSaid = (said: unknown) => said !== undefined && said !== null && said !== ''
const inWords = (said: unknown, most?: number) => plainWords(typeof said === 'string' ? said : JSON.stringify(said), most)

const answerText = ({ body, message }: SourceError) => (isSaid(body) ? inWords(body, 300) : message)

/** The fields the source refused, each with why: those its answer names, or all that were sent when it names none of them. */
export const refusedFields = (synced: Synced, sent: Readonly<Record<string, unknown>>, error: SourceError): Record<string, string> => {
  const { status, body } = error
  const told = status === undefined ? undefined : runOwn(() => synced.sync.push!.refusal?.({ status, body }))
  // What the app reads from an answer of another shape is often none, or a list.
  const reasonOf = (said: unknown) => (isSaid(said) ? inWords(said) : answerText(error))
  // A field is the one named when what it sends holds something at that path.
  const named = Object.entries(told?.fields ?? {}).flatMap(([path, reason]) =>
    Object.entries(sent).flatMap(([name, value]) => (valueAt(sourceBody(synced, { [name]: value }), path) === undefined ? [] : [[name, reasonOf(reason)]])))
  return Object.fromEntries(named.length > 0 ? named : Object.keys(sent).map((name) => [name, reasonOf(told?.reason)]))
}

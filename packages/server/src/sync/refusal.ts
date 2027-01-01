import type { SyncRefused } from '@protobase/schema/internal'
import { valueAt } from './map-row'
import { runOwn } from './own-code'
import { sourceBody } from './source-body'
import type { SourceError } from './source-error'
import type { Synced } from './synced'

const byStatus: Record<number, SyncRefused> = { 401: 'forbidden', 403: 'forbidden', 404: 'gone', 410: 'gone' }

export const refusalOf = ({ status }: SourceError): SyncRefused => byStatus[status ?? 0] ?? 'invalid'

const answerText = ({ body, message }: SourceError) => {
  if (body === undefined || body === '') return message
  return (typeof body === 'string' ? body : JSON.stringify(body)).slice(0, 300)
}

/** The fields the source refused, each with why: those its answer names, or all that were sent when it names none of them. */
export const refusedFields = (synced: Synced, sent: Readonly<Record<string, unknown>>, error: SourceError): Record<string, string> => {
  const { status, body } = error
  const told = status === undefined ? undefined : runOwn(() => synced.sync.push!.refusal?.({ status, body }))
  // A field is the one named when what it sends holds something at that path.
  const named = Object.entries(told?.fields ?? {}).flatMap(([path, reason]) =>
    Object.entries(sent).flatMap(([name, value]) => (valueAt(sourceBody(synced, { [name]: value }), path) === undefined ? [] : [[name, reason]])))
  return Object.fromEntries(named.length > 0 ? named : Object.keys(sent).map((name) => [name, told?.reason ?? answerText(error)]))
}

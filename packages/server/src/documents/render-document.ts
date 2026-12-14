import { scopeValue } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import { assistantRecords, toolKey, type RecordKeyInput } from '../assistant/records'
import type { Deps } from '../deps'
import { HttpProblem, notFound } from '../problem'
import { readRecord } from '../read-service'
import type { Entry } from '../registry'
import type { Row, Session } from '../types'
import type { ServedDocument } from './check-documents'
import { documentData } from './document-data'
import type { FunctionDocuments, RenderedDocument } from './function-documents'


/** The document named `name` of `resource`; a 404 when it has none. */
export const servedDocument = (deps: Deps, resource: string, name: string) => {
  const served = deps.documents?.get(resource)?.get(name)
  if (!served) throw notFound(`${resource} has no document "${name}"`)
  return served
}

/** The file's name: the document's `filename` filled from the record, or its own name with its renderer's extension. */
export const documentFilename = (served: ServedDocument, record: Row) => {
  const { filename, name } = served.model
  const filled = filename === undefined ? '' : fillText(filename, (path) => valueText(scopeValue({ stack: [], root: record }, path))).trim()
  return filled === '' ? `${name}.${served.renderer.extension}` : filled
}

/** The record a document draws, as the caller may read it; a 404 for a caller who may not read the resource at all. */
export const documentRecord = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[]) => {
  const read = await readRecord(deps, entry, session, key).catch((error: unknown) => {
    if (error instanceof HttpProblem && error.status === 403) throw notFound(`No ${entry.name} with this key`)
    throw error
  })
  return read.record
}

/** Draws the document of `record` as `session` reads, every read under that caller's access. */
export const drawDocument = async (deps: Deps, session: Session, served: ServedDocument, record: Row): Promise<RenderedDocument> => {
  const models = Object.fromEntries(deps.registry.entries.map((entry) => [entry.name, entry.model]))
  const data = await documentData({ records: assistantRecords(deps, session), models, plan: served.plan, resource: served.model.resource, record })
  const bytes = await served.renderer.render(served.model.tree, { ...data, ...(deps.locale && { locale: deps.locale }) })
  return { bytes, type: served.renderer.type, filename: documentFilename(served, record) }
}

/**
 * The document named `name` of the record of `resource` with `key`, drawn as `session` reads it, as functions and jobs
 * draw one: a record the caller cannot read, or a document the resource does not have, rejects with a 404.
 */
export const renderDocument = async (deps: Deps, session: Session, resource: string, key: RecordKeyInput, name: string) => {
  const served = servedDocument(deps, resource, name)
  const found = toolKey(deps, resource, key)
  return drawDocument(deps, session, served, await documentRecord(deps, found.entry, session, found.key))
}

export const callerDocuments = (deps: Deps, session: Session): FunctionDocuments => ({ render: (resource, key, name) => renderDocument(deps, session, resource, key, name) })

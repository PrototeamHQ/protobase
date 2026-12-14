import type { Client } from '@protobase/client'
import { fillText, valueText } from '@protobase/schema/internal'
import type { ProjectUi } from '../pages/project-ui'
import { fileViewerFor } from './built-in-viewers'
import type { ViewedField } from './file-viewer-page'

/** A record's document as `/meta` names it. */
export type MetaDocument = { name: string; type: string; extension: string; filename?: string }

/**
 * The record's document named `name` as a viewed file, with the viewer for its media type when there is one: its
 * address on the API, which draws it, or serves the file stored for it, as the person may read the record; and its file
 * name filled from the record, or `<name>.<extension>` as the server names it. `undefined` for a document the resource does not have.
 */
export const viewedDocument = (ui: ProjectUi, client: Pick<Client, 'documentUrl'>, documents: readonly MetaDocument[], at: { resource: string; key: string; record: Record<string, unknown> }, name: string): ViewedField | undefined => {
  const document = documents.find((each) => each.name === name)
  if (!document) return
  const url = client.documentUrl(at.resource, at.key, name)
  const filled = document.filename === undefined ? '' : fillText(document.filename, (path) => valueText(at.record[path])).trim()
  const file = { uri: url, name: filled || `${name}.${document.extension}`, type: document.type, url }
  const viewer = fileViewerFor(ui, document.type)
  return viewer ? { field: name, file, viewer } : { field: name, file }
}

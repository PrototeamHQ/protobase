import { scopeValue } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import type { ProjectUi } from '../pages/project-ui'
import { fileViewerFor } from './built-in-viewers'
import type { FileViewer } from './file-viewer'

/** A record's document as `/meta` names it. */
export type MetaDocument = { name: string; type: string; extension: string; filename?: string }

/** A record's document to open: its name, its file's name and media type, and the viewer for that type when there is one. */
export type ViewedDocument = { name: string; filename: string; type: string; viewer?: FileViewer }

/**
 * The record's document named `name`, with the viewer for its media type when there is one, and its file name filled from
 * the record, or `<name>.<extension>`, as the server names it. `undefined` for a document the resource does not have.
 */
export const viewedDocument = (ui: ProjectUi, documents: readonly MetaDocument[], record: Record<string, unknown>, name: string): ViewedDocument | undefined => {
  const document = documents.find((each) => each.name === name)
  if (!document) return
  const filled = document.filename === undefined ? '' : fillText(document.filename, (path) => valueText(scopeValue({ stack: [], root: record }, path))).trim()
  const viewer = fileViewerFor(ui, document.type)
  return { name, filename: filled || `${name}.${document.extension}`, type: document.type, ...(viewer && { viewer }) }
}

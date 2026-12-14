import { notFound } from '../problem'

// How a function or a job draws a record's document: types and the stand-in of a context made without the app's
// documents, kept apart from the drawing so the contexts' types import nothing of it.

/** A document drawn for one record: the file's bytes, its media type, and its name from the document's `filename`. */
export type RenderedDocument = { bytes: Uint8Array<ArrayBuffer>; type: string; filename: string }

/** How a function or a job draws documents, as the caller it runs as. */
export type FunctionDocuments = {
  /**
   * Draws the document `name` of the record of `resource` with `key` (its URL text, a scalar, or a composite key's
   * parts), as `GET <api>/<resource>/<key>/<name>` serves it when it holds no stored file: the bytes, such as a PDF's,
   * to attach to an email or store in a file field.
   */
  render(resource: string, key: string | number | Array<string | number>, name: string): Promise<RenderedDocument>
}

/** The documents of a context made without the app's, which refuse to draw. */
export const noDocuments = (): FunctionDocuments => ({ render: (resource, _key, name) => Promise.reject(notFound(`${resource} has no document "${name}"`)) })

import type { LayoutNode, ValueScope } from '@protobase/layout'

// What a plugin that draws documents gives the server, and what the server gives it to draw one: the record, the rows
// its reading blocks planned, and its conditions decided, every read under the caller's access.

/** What a renderer reads as it draws a document for one record. */
export type DocumentData = {
  /** Where the tree's root draws: the record, `@root` and the bottom of the stack. */
  scope: ValueScope
  /**
   * The records the reading block at `pointer` (a JSON Pointer into the tree, as `pointerOf` writes it) draws where
   * `scope` is: a `ReferenceField`'s or `RecordCard`'s record, or the list of a `ReferenceManyField`, which its
   * `RecordsIterator` draws each of.
   */
  rows(pointer: string, scope: ValueScope): Record<string, unknown>[]
  /** The value of a field's `path` where `scope` is; a path through a relation reads the record it points at. */
  value(path: string, scope: ValueScope): Promise<unknown>
  /** Whether `when`, an AIP-160 condition with its `{{path}}`s filled, holds where `scope` is; a path through a relation reads the record it points at. */
  holds(when: string, scope: ValueScope): Promise<boolean>
  /** The app's language, which the field components write in where they name no `locales`. */
  locale?: string
}

/**
 * A renderer of documents whose root is the block `root`, such as `@protobase/documents/server`'s of `Document` as a
 * PDF, which an app lists by package name in `documents.renderers`. A text it cannot draw, such as a character none of
 * its fonts has, rejects with an `HttpProblem` 422.
 */
export type DocumentRenderer = {
  /** The root block of the documents it draws. */
  root: string
  /** The media type of the files it draws, such as `application/pdf`. */
  type: string
  /** The extension of their names, such as `pdf`, for a document that names none of its own. */
  extension: string
  /** Draws `tree` with `data` to the bytes of a file. */
  render(tree: LayoutNode, data: DocumentData): Promise<Uint8Array<ArrayBuffer>>
}

/** Whether a renderer package's default export is a renderer. */
export const isDocumentRenderer = (value: unknown): value is DocumentRenderer =>
  typeof value === 'object' && value !== null && typeof (value as DocumentRenderer).root === 'string' && typeof (value as DocumentRenderer).type === 'string' && typeof (value as DocumentRenderer).extension === 'string' && typeof (value as DocumentRenderer).render === 'function'

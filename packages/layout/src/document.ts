import { isLayoutNode, type LayoutNode } from './node'

// A document: a tree drawn into a file for one record, such as an invoice's PDF, by the renderer of its root block that
// a plugin registers. Its root names the resource of that record, and what the server needs to serve it: the file's
// name, a `{{path}}` text, and the file field a stored copy is served from in place of a drawing.

/** A document as the server holds it, served at `<api>/<resource>/<key>/<name>`. */
export type DocumentModel = {
  name: string
  /** The resource of the record it is drawn for, `@root` in its tree. */
  resource: string
  /** Its tree, rooted in the block its renderer draws, such as `Document`. */
  tree: LayoutNode
  /** The file's name, with `{{path}}`s of the record, such as `{{pdf_filename}}`; the document's name without it. */
  filename?: string
  /** The file field of the record whose file, once it holds one, is served in place of a drawing. */
  stored?: string
}

export type DocumentDefinition = { readonly kind: 'document'; readonly name: string; readonly resource: string; toModel(): DocumentModel }

/** A document's name: a lowercase letter, then lowercase letters, digits, underscores and dashes; never a colon, which starts a method. */
export const documentName = /^[a-z][a-z0-9_-]*$/

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined)

/**
 * A document named `name` of `tree`, whose root names its `resource` and may name its `filename` and `stored` field, for
 * a renderer's own `document()` to return once it checked the tree. Throws on a name or root that cannot be served.
 */
export const documentDefinition = (name: string, tree: LayoutNode): DocumentDefinition => {
  if (!documentName.test(name)) throw new Error(`Document name "${name}" must start with a lowercase letter and hold only lowercase letters, digits, underscores and dashes`)
  if (!isLayoutNode(tree) || tree.custom) throw new Error(`Document "${name}" must be one element, the root block of its renderer`)
  const resource = text(tree.props.resource)
  if (resource === undefined) throw new Error(`Document "${name}": <${tree.type}> names no resource; write the resource of the record it is drawn for, such as resource="invoices"`)
  const filename = text(tree.props.filename)
  const stored = text(tree.props.stored)
  const model: DocumentModel = { name, resource, tree, ...(filename && { filename }), ...(stored && { stored }) }
  return { kind: 'document', name, resource, toModel: () => structuredClone(model) }
}

export const isDocumentDefinition = (value: unknown): value is DocumentDefinition =>
  typeof value === 'object' && value !== null && (value as DocumentDefinition).kind === 'document' && typeof (value as DocumentDefinition).toModel === 'function'

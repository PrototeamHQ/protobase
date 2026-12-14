import { compileReadPlan, treeFindings, type DocumentModel, type ReadPlan } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { isDocumentRenderer, type DocumentRenderer } from './document-renderer'

// The app's documents as the server starts: each checked against the resources and the renderers, with the read plan
// it is drawn with, by resource and then by name, as `<api>/<resource>/<key>/<name>` finds them.

/** A document the server serves: its model, its read plan from its own record, and the renderer of its root. */
export type ServedDocument = { model: DocumentModel; plan: ReadPlan; renderer: DocumentRenderer }

/** The served documents by resource, then by name. */
export type DocumentRegistry = ReadonlyMap<string, ReadonlyMap<string, ServedDocument>>

const problemsOf = (document: DocumentModel, models: Record<string, ResourceModel>, renderers: ReadonlyMap<string, DocumentRenderer>): string[] => {
  const model = Object.hasOwn(models, document.resource) ? models[document.resource] : undefined
  if (!model) return [`its <${document.tree.type} resource="${document.resource}"> names no resource`]
  if (Object.hasOwn(models, document.name)) return [`its name is the name of a resource, whose list ${document.resource}/<key>/${document.name} already is; name it otherwise`]
  if (!renderers.has(document.tree.type)) return [`no renderer draws <${document.tree.type}>; list the package that does in documents.renderers, such as '@protobase/documents/server'`]
  const stored = document.stored === undefined ? [] : model.fields[document.stored]?.type === 'file' ? [] : [`"stored" names ${document.stored}, which is no file field of ${document.resource}`]
  const { problems } = treeFindings(document.tree, { models, actions: () => new Set(), root: document.resource })
  return [...stored, ...problems]
}

/** The reads a document is drawn with: like a page's, but each holds every record it finds, as a document draws them all. */
export const documentPlan = (tree: DocumentModel['tree'], models: Record<string, ResourceModel>, resource: string): ReadPlan => compileReadPlan(tree, { models, root: resource, complete: true }).plan

/**
 * Checks the documents and plans their reads: each names a resource, a name no resource has, a renderer of its root, a
 * stored file field when it names one, and fields and relations the resources have. Throws every problem at once.
 */
export const checkDocuments = (documents: readonly DocumentModel[], models: Record<string, ResourceModel>, renderers: readonly unknown[]): DocumentRegistry => {
  const byRoot = new Map<string, DocumentRenderer>()
  for (const renderer of renderers) {
    if (!isDocumentRenderer(renderer)) throw new Error('A package of documents.renderers exports no renderer: its default export must be { root, type, extension, render }')
    if (byRoot.has(renderer.root)) throw new Error(`Two packages of documents.renderers draw <${renderer.root}>; list one`)
    byRoot.set(renderer.root, renderer)
  }
  const problems: string[] = []
  const registry = new Map<string, Map<string, ServedDocument>>()
  const seen = new Set<string>()
  for (const document of documents) {
    const at = `Document "${document.name}" of ${document.resource}`
    const id = `${document.resource}/${document.name}`
    if (seen.has(id)) problems.push(`${at}: ${document.resource} has two documents of this name`)
    seen.add(id)
    const own = registry.get(document.resource) ?? new Map<string, ServedDocument>()
    const found = problemsOf(document, models, byRoot)
    problems.push(...found.map((problem) => `${at}: ${problem}`))
    if (found.length > 0) continue
    own.set(document.name, { model: document, plan: documentPlan(document.tree, models, document.resource), renderer: byRoot.get(document.tree.type)! })
    registry.set(document.resource, own)
  }
  if (problems.length > 0) throw new Error(`The documents are not valid:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return registry
}

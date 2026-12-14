import { documentDefinition, type DocumentDefinition, type LayoutNode } from '@protobase/layout'
import { documentProblems } from './check-document'

/**
 * A document named `name`, drawn for one record of its `<Document resource>` as a PDF, exported from `config/index.ts`
 * beside the pages: the server serves it at `<api>/<resource>/<key>/<name>`, functions draw it with
 * `documents.render`, and `a.open(..., { document: name })` opens it. The tree is checked right away, so a broken
 * document stops the config from loading; its fields and paths are checked against the resources as the server starts.
 */
export const document = (name: string, tree: LayoutNode): DocumentDefinition => {
  const problems = documentProblems(tree)
  if (problems.length > 0) throw new Error(`Document "${name}" is not valid:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return documentDefinition(name, tree)
}

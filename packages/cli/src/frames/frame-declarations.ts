import path from 'node:path'
import { ts } from 'ts-morph'

const layoutModule = '@protobase/layout'

/** A frame a module declares with `frame('Name', { bundle })`: its name and its entry module, as an absolute path. */
export type FrameDeclaration = { name: string; bundle: string; file: string }

// The local names `frame` of @protobase/layout goes by in a module: imported by name, or through a namespace.
const frameImports = (source: ts.SourceFile) => {
  const named = new Set<string>()
  const namespaces = new Set<string>()
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== layoutModule) continue
    const bindings = statement.importClause?.namedBindings
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text)
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) if ((element.propertyName ?? element.name).text === 'frame') named.add(element.name.text)
  }
  return { named, namespaces }
}

// The `bundle` of a frame's options, when it is written as a string
const bundleOf = (options: ts.Expression | undefined) => {
  if (!options || !ts.isObjectLiteralExpression(options)) return
  for (const property of options.properties) {
    if (ts.isPropertyAssignment(property) && property.name.getText() === 'bundle' && ts.isStringLiteralLike(property.initializer)) return property.initializer.text
  }
  return
}

/**
 * The frames a module declares with `frame('Name', { bundle: './main.tsx' })` from @protobase/layout, read from its
 * source, each bundle resolved from the module's folder. A frame whose name or bundle is not a string is refused: the
 * build could not find what to bundle.
 */
export const declaredFrames = (code: string, file: string): FrameDeclaration[] => {
  if (!code.includes(layoutModule)) return []
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const { named, namespaces } = frameImports(source)
  if (named.size === 0 && namespaces.size === 0) return []
  const isFrame = (callee: ts.Expression) =>
    (ts.isIdentifier(callee) && named.has(callee.text)) || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'frame' && ts.isIdentifier(callee.expression) && namespaces.has(callee.expression.text))
  const found: FrameDeclaration[] = []
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && isFrame(node.expression)) {
      const [name, options] = node.arguments
      const bundle = bundleOf(options)
      if (!name || !ts.isStringLiteralLike(name) || bundle === undefined) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart())
        throw new Error(`${file}:${line + 1}: frame() takes its name and its bundle as strings, such as frame('SystemMap', { bundle: './system-map/main.tsx' }), so the build can find what to bundle`)
      }
      found.push({ name: name.text, bundle: path.resolve(path.dirname(file), bundle), file })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

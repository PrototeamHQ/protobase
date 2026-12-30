import path from 'node:path'
import { parseSync, Visitor, type ESTree } from 'vite'
import { positionAt } from '../build/position-at'

const layoutModule = '@protobase/layout'

/** A frame a module declares with `frame('Name', { bundle })`: its name and its entry module, as an absolute path. */
export type FrameDeclaration = { name: string; bundle: string; file: string }

// The local names `frame` of @protobase/layout goes by in a module: imported by name, or through a namespace.
const frameImports = (program: ESTree.Program) => {
  const named = new Set<string>()
  const namespaces = new Set<string>()
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.source.value !== layoutModule) continue
    for (const specifier of statement.specifiers) {
      if (specifier.type === 'ImportNamespaceSpecifier') namespaces.add(specifier.local.name)
      if (specifier.type === 'ImportSpecifier' && specifier.imported.type === 'Identifier' && specifier.imported.name === 'frame') named.add(specifier.local.name)
    }
  }
  return { named, namespaces }
}

// The text of a string, in quotes or in backticks without a value
const stringOf = (node: ESTree.Node | undefined) => {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0]!.value.cooked ?? undefined
  return
}

// The `bundle` of a frame's options, when it is written as a string
const bundleOf = (options: ESTree.Node | undefined) => {
  if (options?.type !== 'ObjectExpression') return
  for (const property of options.properties) {
    if (property.type !== 'Property' || property.computed || property.key.type !== 'Identifier' || property.key.name !== 'bundle') continue
    const bundle = stringOf(property.value)
    if (bundle !== undefined) return bundle
  }
  return
}

/**
 * The frames a module declares with `frame('Name', { bundle: './main.tsx' })` from @protobase/layout, read from its
 * source, each bundle resolved from the module's folder. A frame whose name or bundle is not a string is refused: the
 * build could not find what to bundle. A module that does not parse declares none; bundling the config reports it.
 */
export const declaredFrames = (code: string, file: string): FrameDeclaration[] => {
  if (!code.includes(layoutModule)) return []
  const { program } = parseSync(file, code, { lang: /\.[jt]sx$/.test(file) ? 'tsx' : 'ts', preserveParens: false })
  const { named, namespaces } = frameImports(program)
  if (named.size === 0 && namespaces.size === 0) return []
  const isFrame = (callee: ESTree.Node) =>
    (callee.type === 'Identifier' && named.has(callee.name)) || (callee.type === 'MemberExpression' && !callee.computed && callee.property.name === 'frame' && callee.object.type === 'Identifier' && namespaces.has(callee.object.name))
  const found: FrameDeclaration[] = []
  new Visitor({
    CallExpression: (call) => {
      if (!isFrame(call.callee)) return
      const name = stringOf(call.arguments[0])
      const bundle = bundleOf(call.arguments[1])
      if (name === undefined || bundle === undefined) {
        throw new Error(`${file}:${positionAt(code, call.start).line}: frame() takes its name and its bundle as strings, such as frame('SystemMap', { bundle: './system-map/main.tsx' }), so the build can find what to bundle`)
      }
      found.push({ name, bundle: path.resolve(path.dirname(file), bundle), file })
    },
  }).visit(program)
  return found
}

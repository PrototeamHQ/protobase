import { Node, Project, SyntaxKind, type CallExpression } from 'ts-morph'

export type ModuleImport = { specifier: string; exported: string; alias: string }

const textImport = ({ alias, exported, specifier }: ModuleImport) =>
  `import ${exported === 'default' ? alias : `{ ${exported} as ${alias} }`} from ${JSON.stringify(specifier)}`

/** Only touches a literal module array in a direct defineConfig({...}) export, leaving other source text alone. */
export const configEditor = (file: string, text: string) => {
  const project = new Project({ useInMemoryFileSystem: true })
  const source = project.createSourceFile(file, text)
  const declarations = source.getExportAssignments()
  const call = declarations.length === 1 ? declarations[0]!.getExpressionIfKind(SyntaxKind.CallExpression) : undefined
  const config = call?.getExpression().getText() === 'defineConfig' && call.getArguments().length === 1
    ? call.getArguments()[0]?.asKind(SyntaxKind.ObjectLiteralExpression) : undefined
  const property = config?.getProperty('modules')
  const array = property && Node.isPropertyAssignment(property) ? property.getInitializerIfKind(SyntaxKind.ArrayLiteralExpression) : undefined
  const writable = config?.getProperties().every((prop) => !Node.isSpreadAssignment(prop) && (!Node.isPropertyNamed(prop) || !Node.isComputedPropertyName(prop.getNameNode()))) && (!property || array?.getElements().every(Node.isCallExpression))
  const identifiers = new Set(source.getDescendantsOfKind(SyntaxKind.Identifier).map((id) => id.getText()))
  const freshAlias = (name: string) => {
    const stem = `pb_${name.replaceAll('-', '_')}`
    let alias = stem
    for (let i = 2; identifiers.has(alias); i++) alias = `${stem}_${i}`
    identifiers.add(alias)
    return alias
  }
  const insertImport = ({ alias, exported, specifier }: ModuleImport) => {
    source.insertImportDeclaration(source.getImportDeclarations().length, {
      moduleSpecifier: specifier,
      ...(exported === 'default' ? { defaultImport: alias } : { namedImports: [{ name: exported, alias }] }),
    })
  }
  // An import of a constructor can be removed only when its module call was its only use.
  const forgetImport = (call: CallExpression) => {
    const identifier = call.getExpressionIfKind(SyntaxKind.Identifier)
    if (!identifier) return
    const name = identifier.getText()
    const spec = source.getImportDeclarations().find((entry) =>
      entry.getDefaultImport()?.getText() === name || entry.getNamedImports().some((part) => (part.getAliasNode() ?? part.getNameNode()).getText() === name),
    )
    if (!spec) return
    const part = spec.getNamedImports().find((item) => (item.getAliasNode() ?? item.getNameNode()).getText() === name)
    const binding = part ? part.getAliasNode() ?? part.getNameNode() : spec.getDefaultImport()
    if (!binding || !Node.isIdentifier(binding)) return
    const clean = () => {
      if (binding.findReferencesAsNodes().some((ref) => ref.getFirstAncestorByKind(SyntaxKind.ImportDeclaration) !== spec)) return
      if (part && (spec.getNamedImports().length > 1 || spec.getDefaultImport())) part.remove()
      else if (!part && (spec.getNamedImports().length > 0 || spec.getNamespaceImport())) spec.removeDefaultImport()
      else spec.remove()
    }
    return clean
  }
  const declareResources = () => {
    const property = config?.getProperty('resources')
    if (writable && property && Node.isPropertyAssignment(property)
      && property.getInitializerIfKind(SyntaxKind.StringLiteral)?.getLiteralValue() === 'none') property.remove()
  }
  return { source, declareResources, config: writable ? config : undefined, array: writable ? array : undefined, freshAlias, insertImport, forgetImport, textImport }
}

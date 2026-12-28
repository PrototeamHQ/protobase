import ts from 'typescript'

// Both schemas come from the config types. The editor schema leaves out code values and includes `$env` at the
// positions that can read the environment. The runtime schema checks the values after resolving those references.

export type Schema = Record<string, unknown>

const envRef = { $ref: '#/definitions/EnvValue' }

/** `{ "$env": "NAME", "default": ..., "split": "," }`: a value read from the environment when the config is read. */
export const envValueSchema: Schema = {
  description: 'A value read from the environment variable `$env`: `default` when it is unset or empty, and with `split` the list of its non-empty parts.',
  type: 'object',
  properties: { $env: { type: 'string' }, default: {}, split: { type: 'string' } },
  required: ['$env'],
  additionalProperties: false,
}

// Environment variables supply text, or a list when split.
const readsText = (schema: Schema) => schema.type === 'string' || schema.type === 'array' || typeof schema.const === 'string'
  || (Array.isArray(schema.enum) && schema.enum.some((value) => typeof value === 'string'))
const readsNumber = (schema: Schema) => schema.type === 'number' || schema.type === 'integer' || typeof schema.const === 'number'
  || (Array.isArray(schema.enum) && schema.enum.length > 0 && schema.enum.every((value) => typeof value === 'number'))

const numericLimits = (tags: ts.JSDocTagInfo[]): Schema => {
  const integer = tags.find(({ name }) => name === 'configInteger')
  if (integer) {
    const [minimum, maximum = Number.MAX_SAFE_INTEGER] = ts.displayPartsToString(integer.text).trim().split(/\s+/).map(Number)
    if (!Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum) || minimum! > maximum) throw new Error('Invalid @configInteger range')
    return { type: 'integer', minimum, maximum }
  }
  const limits: Schema = {}
  for (const [tag, key] of [['configMinimum', 'minimum'], ['configExclusiveMinimum', 'exclusiveMinimum']] as const) {
    const text = ts.displayPartsToString(tags.find(({ name }) => name === tag)?.text).trim()
    if (!text) continue
    const limit = Number(text)
    if (!Number.isFinite(limit)) throw new Error(`Invalid @${tag}: ${text}`)
    limits[key] = limit
  }
  return limits
}

/** The schemas of the types a program's checker gives, sharing the definitions of named types. */
export const schemaWriter = (program: ts.Program, runtime = false) => {
  const checker = program.getTypeChecker()
  const definitions: Record<string, Schema> = {}
  const named = new Map<ts.Type, string>()
  const inProgress = new Set<ts.Type>()

  const description = (symbol: ts.Symbol) => ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim()

  // A value JSON cannot write: a function, or an instance of a class of the standard library such as URL or Date.
  const isNonData = (type: ts.Type) => {
    if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) return true
    const symbol = type.getSymbol()
    if (!symbol || !(symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface)) || checker.isArrayType(type) || checker.isTupleType(type)) return false
    return (symbol.getDeclarations() ?? []).some((declaration) => program.isSourceFileDefaultLibrary(declaration.getSourceFile()))
  }

  // An object type of a dependency, such as Better Auth's social providers, which its own checks cover: any object.
  const isThirdParty = (type: ts.Type) => {
    const declarations = (type.aliasSymbol ?? type.getSymbol())?.getDeclarations() ?? []
    const outside = (file: ts.SourceFile) => file.fileName.includes('/node_modules/') && !program.isSourceFileDefaultLibrary(file)
    return declarations.length > 0 && declarations.every((declaration) => outside(declaration.getSourceFile()))
  }

  // A value position: the value's schema, or an $env value where the runtime can read one.
  const valueOf = (type: ts.Type, limits: Schema = {}): Schema | undefined => {
    const schema = schemaOf(type)
    if (!schema) return undefined
    const union = Object.keys(schema).length === 1 && Array.isArray(schema.anyOf)
    const members = (union ? schema.anyOf as Schema[] : [schema])
      .map((member) => member.type === 'number' ? { ...member, ...limits } : member)
    if (!runtime && (members.some(readsText) || members.every(readsNumber))) return { anyOf: [...members, envRef] }
    return union ? { anyOf: members } : members[0]
  }

  const unionOf = (types: ts.Type[]): Schema | undefined => {
    const kept = types.filter((member) => !(member.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)))
    const booleans = kept.filter((member) => member.flags & ts.TypeFlags.BooleanLiteral)
    const others = kept.filter((member) => !(member.flags & ts.TypeFlags.BooleanLiteral))
    const schemas = [...(booleans.length === 2 ? [{ type: 'boolean' }] : booleans.map(schemaOf)), ...others.map(schemaOf)].filter((schema): schema is Schema => schema !== undefined)
    if (schemas.some((schema) => Object.keys(schema).length === 0)) return {}
    const consts = schemas.filter((schema) => 'const' in schema)
    const rest = schemas.filter((schema) => !('const' in schema))
    const merged = [...(consts.length > 1 ? [{ enum: consts.map((schema) => schema.const) }] : consts), ...rest]
    if (merged.length === 0) return undefined
    return merged.length === 1 ? merged[0] : { anyOf: merged }
  }

  const objectOf = (type: ts.Type): Schema => {
    const properties: Record<string, Schema> = {}
    const required: string[] = []
    for (const property of checker.getPropertiesOfType(type)) {
      const tags = property.getJsDocTags(checker)
      const value = valueOf(checker.getTypeOfSymbol(property), numericLimits(tags))
      if (!value) continue
      const text = description(property)
      const format = runtime && tags.find((tag) => tag.name === 'configFormat')
      const example = runtime && tags.find((tag) => tag.name === 'configExample')
      properties[property.name] = {
        ...(!runtime && text && { description: text }),
        ...value,
        ...(format && { format: ts.displayPartsToString(format.text) }),
        ...(example && { example: ts.displayPartsToString(example.text) }),
      }
      if (!(property.flags & ts.SymbolFlags.Optional)) required.push(property.name)
    }
    const index = checker.getIndexInfosOfType(type).find((info) => info.keyType.flags & ts.TypeFlags.String)
    const additional = index ? valueOf(index.type) : undefined
    return {
      type: 'object',
      ...(Object.keys(properties).length > 0 && { properties }),
      ...(required.length > 0 && { required }),
      additionalProperties: additional ?? (index ? true : false),
    }
  }

  // A named type, such as an interface or a type alias without type arguments, becomes a definition.
  const nameOf = (type: ts.Type) => {
    if (type.aliasSymbol) return type.aliasTypeArguments?.length ? undefined : type.aliasSymbol.name
    const symbol = type.getSymbol()
    if (!symbol || symbol.name.startsWith('__') || !(symbol.flags & ts.SymbolFlags.Interface)) return undefined
    return (type as ts.TypeReference).typeArguments?.length ? undefined : symbol.name
  }

  const reserveDefinition = (type: ts.Type, name: string) => {
    let key = name
    for (let n = 2; key in definitions; n++) key = `${name}${n}`
    named.set(type, key)
    definitions[key] = {}
    return key
  }
  const reference = (key: string) => ({ $ref: `#/definitions/${key}` })

  // Runtime validation follows named recursive types all the way down, including unions such as JsonValue.
  // The editor schema leaves recursive positions open.
  const schemaOf = (type: ts.Type): Schema | undefined => {
    if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {}
    if (type.flags & ts.TypeFlags.Never) return undefined
    if (type.isStringLiteral() || type.isNumberLiteral()) return { const: type.value }
    if (type.flags & ts.TypeFlags.BooleanLiteral) return { const: checker.typeToString(type) === 'true' }
    if (type.flags & ts.TypeFlags.String || type.flags & ts.TypeFlags.TemplateLiteral) return { type: 'string' }
    if (type.flags & ts.TypeFlags.Number) return { type: 'number' }
    if (type.flags & ts.TypeFlags.Boolean) return { type: 'boolean' }
    if (type.flags & ts.TypeFlags.Null) return { type: 'null' }
    const unionName = runtime && type.isUnion() ? nameOf(type) : undefined
    const knownUnion = unionName && named.get(type)
    if (knownUnion) return reference(knownUnion)
    if (inProgress.has(type)) {
      const key = runtime && (named.get(type) ?? (unionName && reserveDefinition(type, unionName)))
      return key ? reference(key) : {}
    }
    inProgress.add(type)
    const schema = compositeOf(type)
    inProgress.delete(type)
    const unionKey = unionName && named.get(type)
    if (unionKey && schema) {
      definitions[unionKey] = schema
      return reference(unionKey)
    }
    return schema
  }

  // A union, an array, a tuple or an object.
  const compositeOf = (type: ts.Type): Schema | undefined => {
    if (type.isUnion()) return unionOf(type.types)
    if (checker.isTupleType(type)) {
      const items = checker.getTypeArguments(type as ts.TypeReference).map((item) => valueOf(item) ?? {})
      return { type: 'array', items, minItems: items.length, maxItems: items.length }
    }
    if (checker.isArrayType(type)) {
      const item = valueOf(checker.getTypeArguments(type as ts.TypeReference)[0]!)
      return item ? { type: 'array', items: item } : undefined
    }
    if (!(type.flags & ts.TypeFlags.Object) && !type.isIntersection()) return {}
    if (isNonData(type)) {
      if (!runtime) return undefined
      return { type: type.getCallSignatures().length || type.getConstructSignatures().length ? 'function' : 'object' }
    }
    if (runtime && (type.aliasSymbol ?? type.getSymbol())?.getJsDocTags(checker).some((tag) => tag.name === 'configOpaque')) return { type: 'object' }
    if (isThirdParty(type)) return runtime ? { type: 'object', additionalProperties: {} } : { type: 'object' }
    const name = nameOf(type)
    if (!name) return objectOf(type)
    const known = named.get(type)
    if (known) return reference(known)
    const key = reserveDefinition(type, name)
    definitions[key] = objectOf(type)
    return reference(key)
  }

  return { schemaOf, definitions }
}

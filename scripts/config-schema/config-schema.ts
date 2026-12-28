import path from 'node:path'
import ts from 'typescript'
import { envValueSchema, schemaWriter, type Schema } from './schema-of'

const root = path.join(import.meta.dirname, '..', '..')
/** Where the schema is published: in @protobase/config, beside the types it is made from. */
export const schemaFile = path.join(root, 'packages/config/schema.json')
export const runtimeSchemaFile = path.join(root, 'packages/cli/src/config/runtime-schema.json')

/** The JSON Schema of protobase.config.json, made from the project's plain settings. */
export const configSchema = (runtime = false) => {
  const configTypes = path.join(root, runtime ? 'packages/config/src/index.ts' : 'packages/config/src/config.ts')
  const name = runtime ? 'ProtobaseConfig' : 'ConfigSettings'
  const { config } = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile)
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root)
  const program = ts.createProgram([configTypes], options)
  const checker = program.getTypeChecker()
  const exported = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(configTypes)!)!)
  const symbol = exported.find((entry) => entry.name === name)
  if (!symbol) throw new Error(`${configTypes} exports no ${name}`)
  const { schemaOf, definitions } = schemaWriter(program, runtime)
  const ref = schemaOf(checker.getDeclaredTypeOfSymbol(symbol))!.$ref as string
  const { [name]: top, ...rest } = definitions
  if (ref !== `#/definitions/${name}` || !top) throw new Error(`${name} became ${ref}`)
  const properties = top.properties as Record<string, Schema>
  const editorSchema = { $schema: { description: 'The JSON Schema this file follows, such as ./node_modules/@protobase/config/schema.json.', type: 'string' } }
  if (runtime) return {
    ...top,
    properties: { $schema: { type: 'string' }, ...properties },
    definitions: { EnvValue: envValueSchema, ...rest },
  }
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'protobase.config.json',
    description: "A Protobase project's config, as protobase.config.ts's ProtobaseConfig types it: one flat object of plain data, everything optional.",
    ...top,
    properties: { ...editorSchema, ...properties },
    definitions: { EnvValue: envValueSchema, ...rest },
  }
}

/** The schema as the file holds it. */
export const configSchemaText = () => `${JSON.stringify(configSchema(), null, 2)}\n`

/** The same settings as a runtime schema, including the kinds of values that come from code. */
export const runtimeSchemaText = () => `${JSON.stringify(configSchema(true), null, 2)}\n`

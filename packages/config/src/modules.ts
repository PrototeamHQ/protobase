import type { ConfigSettings } from './config'
import { describeModuleOptions, strictOptionSchema, type ModuleOptionIssue } from './module-options'

/** A dependency and the reason it is needed. A binding can satisfy it with a resource declared in the app. */
export type ModuleRequirement = {
  module: string
  range: string
  reason: string
  /** The package to install when the dependency is missing. */
  package: string
  /** An option whose value can be the name of a resource backed by an existing table, instead of this dependency. */
  resourceOption?: string
}

/** The data a module publishes alongside its source. */
export type ModuleManifest = {
  id: string
  package: string
  /** The constructor's export from the package, or from the local module entry. */
  export: string
  version: string
  protobase: string
  requirements?: readonly ModuleRequirement[]
  /** Links users can opt into through a group when both modules are selected. */
  links?: readonly { with: string; link: string; group: string }[]
  options: Record<string, unknown>
}

/** The optional settings and option-dependent code a module contributes. */
export type ModuleSetup<Resources extends Record<string, unknown> = Record<string, unknown>> = {
  config?: ConfigSettings
  /** Additional exports for the module's config folder, such as a resource built from an option. */
  resources?: () => Resources | Promise<Resources>
  /** Render a source SQL step with this installation's options. A step's rendered SQL is immutable once recorded. */
  migration?: (file: string, sql: string) => string
}

/** One configured module, returned by its constructor. */
export type AppModule<Resources extends Record<string, unknown> = Record<string, unknown>> = ModuleSetup<Resources> & {
  manifest: ModuleManifest
  entry: string
  options: object
  /** Validation issues, collected by the loader before it loads any module contributions. */
  invalidOptions?: ModuleOptionIssue[]
  /** Check the unparsed options using the loader's checker for published option schemas. */
  validateOptions?: (unknownKeys: (schema: Record<string, unknown>, input: unknown) => { keys: string[]; unmatched: string[] }) => ModuleOptionIssue[]
}

// A schema such as a Zod object. Its input types, parser and Standard JSON Schema conversion describe the same options.
type ModuleSchema<Input extends object, Output extends object> = {
  safeParse(input: unknown):
    | { success: true; data: Output }
    | { success: false; error: { issues: Parameters<typeof describeModuleOptions>[2] } }
  '~standard': {
    types?: { input: Input; output: Output } | undefined
    jsonSchema: { input(options: { target: 'draft-2020-12' }): Record<string, unknown> }
  }
}

/**
 * Defines a typed module constructor in its source entry. Pass `import.meta.url`, its metadata, an object schema
 * for its options, and optionally a function of the parsed options. The constructor's manifest is also JSON data.
 */
export const defineModule = <Input extends object, Output extends object, Resources extends Record<string, unknown> = {}>(
  entry: string,
  metadata: Omit<ModuleManifest, 'options'>,
  schema: ModuleSchema<Input, Output>,
  setup?: (options: Output) => ModuleSetup<Resources>,
) => {
  const manifest = { ...metadata, options: strictOptionSchema(schema['~standard'].jsonSchema.input({ target: 'draft-2020-12' }), `${metadata.package}/${metadata.id}`) }
  const make = (...args: {} extends Input ? [options?: Input] : [options: Input]): AppModule<Resources> => {
    const input = args[0] === undefined ? {} : args[0]
    const parsed = schema.safeParse(input)
    const issues = parsed.success ? [] : parsed.error.issues
    const validateOptions: NonNullable<AppModule['validateOptions']> = (unknownKeys) => {
      const { keys, unmatched } = unknownKeys(manifest.options, input)
      const reported = describeModuleOptions(manifest.options, keys, issues)
      if (parsed.success) reported.push(...unmatched.map((option) => ({ option, message: 'The keys do not match an allowed option shape.' })))
      return reported
    }
    if (!parsed.success) return { entry, options: {}, manifest, validateOptions, invalidOptions: describeModuleOptions(manifest.options, [], issues) }
    return { ...setup?.(parsed.data), entry, options: parsed.data, manifest, validateOptions }
  }
  return Object.assign(make, { manifest })
}

/** A direct module selection or the modules returned by a group constructor. */
export type ModuleSelection = AppModule | readonly AppModule[]

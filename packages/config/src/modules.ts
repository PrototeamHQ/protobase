import type { ConfigSettings } from './config'
import { describeModuleOptions, strictOptionSchema, type ModuleOptionIssue } from './module-options'
import { keptOptionDefaults, recordedOptionIssue, type ModuleSettingDefaults, type ModuleSettings, type ModuleSettingValue } from './module-settings'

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

type AppSettingMatch = {
  /** Dot-separated keys in protobase.config.ts. */
  path: keyof ConfigSettings | `${keyof ConfigSettings}.${string}`
  /** Public value the setting must contain to match. Omit it to match an enabled setting. */
  value?: ModuleSettingValue
}

/** An app-wide setting the module needs, declared from its parsed options. */
export type AppSettingRequirement = AppSettingMatch & {
  reason: string
  /** Check this requirement only while a setting in the resolved app config matches. */
  when?: AppSettingMatch
  /** Skip this requirement while a setting in the resolved app config matches. */
  unless?: AppSettingMatch
  /** A public example to show when the app can choose its own value. */
  example?: ModuleSettingValue
  /** A boolean constructor option the app can set to false to remove this requirement. */
  option?: string
}

/** The data a module publishes alongside its source. */
export type ModuleManifest = {
  id: string
  package: string
  /** What the module gives an app and when it fits, in one or two plain sentences. */
  description?: string
  /** The constructor's export from the package, or from the local module entry. */
  export: string
  version: string
  protobase: string
  requirements?: readonly ModuleRequirement[]
  /** Links users can opt into through a group when both modules are selected. */
  links?: readonly { with: string; link: string; group: string }[]
  options: Record<string, unknown>
  /** Public defaults that migration keeps per installation. */
  keptOptions?: ModuleSettingDefaults
}

/** The optional settings and option-dependent code a module contributes. */
export type ModuleSetup<Resources extends Record<string, unknown> = Record<string, unknown>> = {
  config?: ConfigSettings
  /** App-wide settings this installation needs the app to supply. */
  appSettings?: readonly AppSettingRequirement[]
  /** Additional exports for the module's config folder, such as a resource built from an option. */
  resources?: () => Resources | Promise<Resources>
  /** Resources the options name, whichever module or app declares them, which the module extends without requiring that module. */
  extends?: readonly string[]
  /** Render a source SQL step with this installation's options. A step's rendered SQL is immutable once recorded. */
  migration?: (file: string, sql: string) => string
}

/**
 * One configured module, returned by its constructor.
 * @configOpaque
 */
export type AppModule<Resources extends Record<string, unknown> = Record<string, unknown>> = ModuleSetup<Resources> & {
  manifest: ModuleManifest
  entry: string
  options: object
  /** Validation issues, collected by the loader before it loads any module contributions. */
  invalidOptions?: ModuleOptionIssue[]
  /** Check the unparsed options using the loader's checker for published option schemas. */
  validateOptions?: (unknownKeys: (schema: Record<string, unknown>, input: unknown) => { keys: string[]; unmatched: string[][]; suggestions?: ReadonlyMap<string, string> }) => ModuleOptionIssue[]
  /** Resolve the selection with the defaults of this installation before loading its contributions. */
  resolveOptions?: (defaults: ModuleSettings) => AppModule<Resources>
  /** Validate a saved default even when the app overrides it. */
  recordedOptionIssue?: (name: string, value: unknown) => string | undefined
  /** Options explicitly supplied by the app. */
  configuredOptions?: object
}

// A schema such as a Zod object. Its input types, parser and Standard JSON Schema conversion describe the same options.
type ModuleSchema<Input extends object, Output extends object> = {
  safeParse(input: unknown):
    | { success: true; data: Output }
    | { success: false; error: { issues: Parameters<typeof describeModuleOptions>[2] } }
  '~standard': {
    types?: { input: Input; output: Output } | undefined
    jsonSchema: { input(options: { target: 'draft-2020-12'; libraryOptions?: Record<string, unknown> }): Record<string, unknown> }
  }
  shape?: Parameters<typeof keptOptionDefaults>[1]
}

/**
 * Defines a typed module constructor in its source entry. Pass `import.meta.url`, its metadata, an object schema
 * for its options, optionally a function of the parsed options, and the public options to keep per installation.
 * A kept option declares its default in the schema and may declare an existingDefault here.
 */
export const defineModule = <Input extends object, Output extends object, Resources extends Record<string, unknown> = {}>(
  entry: string,
  metadata: Omit<ModuleManifest, 'options' | 'keptOptions'> & { keptOptions?: never },
  schema: ModuleSchema<Input, Output>,
  setup?: (options: Output) => ModuleSetup<Resources>,
  keep?: { [Name in keyof Input]?: { existingDefault?: Extract<Input[Name], ModuleSettings[string]> } },
) => {
  const key = `${metadata.package}/${metadata.id}`
  const keptOptions = keep && keptOptionDefaults(key, schema.shape, keep)
  const options = strictOptionSchema(schema['~standard'].jsonSchema.input({ target: 'draft-2020-12', libraryOptions: { unrepresentable: 'any' } }), key)
  const { keptOptions: _supplied, ...manifestMetadata } = metadata
  const manifest: ModuleManifest = { ...manifestMetadata, options, ...(keptOptions && { keptOptions }) }
  const configure = (input: unknown, configuredOptions: object): AppModule<Resources> => {
    const parsed = schema.safeParse(input)
    const issues = parsed.success ? [] : parsed.error.issues
    const validateOptions: NonNullable<AppModule['validateOptions']> = (unknownKeys) => {
      const { keys, unmatched, suggestions } = unknownKeys(manifest.options, input)
      return describeModuleOptions(manifest.options, keys, issues, unmatched, suggestions)
    }
    if (!parsed.success) return { entry, options: {}, configuredOptions, manifest, validateOptions, invalidOptions: describeModuleOptions(manifest.options, [], issues) }
    return { ...setup?.(parsed.data), entry, options: parsed.data, configuredOptions, manifest, validateOptions }
  }
  const make = (...args: {} extends Input ? [options?: Input] : [options: Input]): AppModule<Resources> => {
    const input = args[0] === undefined ? {} : args[0]
    if (!keptOptions || Object.keys(keptOptions).length === 0) return configure(input, input)
    return {
      entry, options: input, configuredOptions: input, manifest,
      resolveOptions: (defaults) => {
        const effective = input && typeof input === 'object' && !Array.isArray(input)
          ? { ...structuredClone(defaults), ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) }
          : input
        return configure(effective, input)
      },
      recordedOptionIssue: (name, value) => recordedOptionIssue(schema.shape, options, name, value),
    }
  }
  return Object.assign(make, { manifest })
}

/** A direct module selection or the modules returned by a group constructor. */
export type ModuleSelection = AppModule | readonly AppModule[]

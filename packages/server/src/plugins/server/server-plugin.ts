import type { z } from 'zod'
import type { ShellSource } from '@protobase/layout'
import type { ActionModel, AnyField, FieldViewModel, JsonValue, ReaderCompute, ResourceModel, ViewModel } from '@protobase/schema'
import type { ViewActions } from '@protobase/schema/internal'
import type { FunctionSource } from '../../functions/define-function'
import type { MetaFrame } from '../../meta-frames'
import type { SessionFact } from '../../shell/session-facts'
import type { DialogSource, PageSource, ViewSource } from '../../types'

// A server plugin adds to an app's config as the server starts, before anything checks, plans or serves it: what it
// adds is data of the kinds the config already holds, or server code, and goes through every check and per-caller
// pruning the app's own config does. Its code runs on the server only.

/** A reader field a plugin adds to a resource of the app: the field it is shown as, the fields it reads and its code. */
export type PluginReaderField = {
  /** The field it is shown as, such as `f.boolean()`: its type, label and formats. */
  field: AnyField
  /** The resource's own fields it reads, by name, which every read that asks for it reads too. */
  reads: readonly string[]
  /** Works out its value for a page of records, once per read (see `ReaderCompute`). */
  compute: ReaderCompute
}

/** What a plugin adds to the app's config. Every name it adds must be free: one the app or another plugin uses stops startup. */
export type ServerPluginContribution = {
  /** Views of the app's resources, as `view()` builds them. */
  views?: ViewSource[]
  /** Composed pages (`page()`); the named trees their trees use join the app's, one name each. */
  pages?: PageSource[]
  /** Dialogs (`dialog()`) that the flows of its actions open. */
  dialogs?: DialogSource[]
  /** Named actions, flows among them, added to every view of a resource, by resource: `{ tasks: (a) => [a.flow(...)] }`. */
  actions?: Record<string, (a: ViewActions) => ActionModel[]>
  /**
   * Hints for fields of the app's views, by resource and field, such as a `format` or a `suffix`: a hint the app's own
   * view gives for the field wins.
   */
  fields?: Record<string, Record<string, FieldViewModel>>
  /** API functions, served at `<systemPath>/functions/<name>` as the app's own (see `defineFunction`). */
  functions?: Record<string, FunctionSource>
  /** Reader fields added to the app's resources, by resource and then by name. */
  readerFields?: Record<string, Record<string, PluginReaderField>>
  /**
   * The pages of the frame elements (`frame()`) its trees draw, by name: each one's path on the app's origin and its
   * SHA-256, as `protobase build` writes them for the app's own frames.
   */
  frames?: Record<string, MetaFrame>
  /** What it adds to the app's shell (`shell()`): top-bar and banner trees, actions of the app, and sign-in options. */
  shell?: ShellSource
  /** Facts worked out from each session, which conditions read as `@session.<name>`, by name (see `SessionFact`). */
  sessionFacts?: Record<string, SessionFact>
}

/** The app's config as a plugin sees it, before plugins add to it: its resources' and views' models. */
export type ServerPluginConfig = { resources: readonly ResourceModel[]; views: readonly ViewModel[] }

/** What a plugin's `contribute` is called with. */
export type ServerPluginInput<S> = {
  /** Its settings, parsed by its `settings` schema. */
  settings: S
  /** The app's config, to add to it as it stands. */
  config: ServerPluginConfig
  /** The server's environment. */
  env: Readonly<Record<string, string | undefined>>
}

/** A server plugin, as `defineServerPlugin` declares it. */
export type ServerPlugin<S = unknown> = {
  readonly kind: 'protobase-server-plugin'
  readonly name: string
  readonly settings?: z.ZodType<S>
  readonly contribute: (input: ServerPluginInput<S>) => ServerPluginContribution
}

/** A plugin the app runs with, the settings it is given and where it was named, for errors. */
export type EnabledServerPlugin = { plugin: ServerPlugin<any>; settings?: Record<string, JsonValue>; source: string }

/** What one plugin added, with the label its errors name it by. */
export type LabeledContribution = { contribution: ServerPluginContribution; label: string }

const pluginName = /^[a-z0-9][a-z0-9-]*$/

/**
 * Declares a server plugin: `name`, in lowercase words joined by `-`; `settings`, a zod schema its settings must pass;
 * and `contribute`, which returns what it adds to the app's config. See
 * [Server plugins](docs/website/src/content/docs/reference/server-plugins.md).
 */
export const defineServerPlugin = <S = Record<string, never>>(definition: { name: string; settings?: z.ZodType<S>; contribute: (input: ServerPluginInput<S>) => ServerPluginContribution }): ServerPlugin<S> => {
  if (!pluginName.test(definition.name)) throw new Error(`Server plugin "${definition.name}" needs a name in lowercase words joined by -, such as members-badges`)
  return { kind: 'protobase-server-plugin', ...definition }
}

/** Whether `value` is a server plugin, as a package's default export should be. */
export const isServerPlugin = (value: unknown): value is ServerPlugin =>
  typeof value === 'object' && value !== null && (value as ServerPlugin).kind === 'protobase-server-plugin'

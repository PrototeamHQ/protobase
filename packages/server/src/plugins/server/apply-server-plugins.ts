import type { ResourceModel } from '@protobase/schema'
import type { FunctionSource } from '../../functions/define-function'
import type { MetaFrame } from '../../meta-frames'
import type { BuiltInReader } from '../../readers/built-in-readers'
import type { DialogSource, PageSource, ViewSource } from '../../types'
import type { LabeledShell } from '../../shell/join-shells'
import { checkFactNames, type SessionFact } from '../../shell/session-facts'
import { claim } from './claimed-names'
import { pluginReaders } from './plugin-readers'
import { pluginSettings } from './plugin-settings-check'
import { viewsWithAdditions } from './plugin-view-additions'
import type { EnabledServerPlugin, LabeledContribution } from './server-plugin'

// The app's config with what its server plugins add: each plugin sees the app's own config, and what it adds is merged
// into it as if the app had declared it, so every startup check and per-caller pruning that follows covers it too.

/** The parts of the config server plugins add to. */
export type PluggableConfig = {
  resources: readonly ResourceModel[]
  views: ViewSource[]
  pages: PageSource[]
  dialogs: DialogSource[]
  functions: Record<string, FunctionSource>
  /** The names of the app's own frame pages that `protobase build` built. */
  frames: readonly string[]
  /** The app's own session facts. */
  sessionFacts: Readonly<Record<string, SessionFact>>
}

/** The config with the plugins' additions, their reader fields by resource and name, and their frames' pages by name. */
export type PluggedConfig = Omit<PluggableConfig, 'resources' | 'frames'> & {
  readers: Record<string, Record<string, BuiltInReader>>
  frames: Record<string, MetaFrame>
  /** The shells the plugins add, in their order, each with the plugin's label. */
  shells: LabeledShell[]
}

// What each plugin adds, called with its parsed settings and the app's own config
const contributions = (config: PluggableConfig, plugins: readonly EnabledServerPlugin[], env: Readonly<Record<string, string | undefined>>): LabeledContribution[] => {
  const seen = new Map<string, string>()
  for (const { plugin, source } of plugins) claim(seen, 'server plugin', plugin.name, source)
  const own = { resources: config.resources, views: config.views.map((view) => view.toModel()) }
  return plugins.map(({ plugin, settings, source }) => {
    const label = `The server plugin "${plugin.name}" (${source})`
    return { contribution: plugin.contribute({ settings: pluginSettings(plugin, settings, label), config: own, env }), label }
  })
}

// Pages, dialogs, functions, frames and session facts are named things: each name once among the app's and every plugin's
const checkNames = (config: PluggableConfig, labeled: readonly LabeledContribution[]) => {
  const pages = new Map(config.pages.map((page) => [page.toModel().name, 'the app']))
  const dialogs = new Map(config.dialogs.map((dialog) => [dialog.toModel().name, 'the app']))
  const functions = new Map(Object.keys(config.functions).map((name) => [name, 'the app']))
  const frames = new Map(config.frames.map((name) => [name, 'the app']))
  const facts = new Map(Object.keys(config.sessionFacts).map((name) => [name, 'the app']))
  for (const { contribution, label } of labeled) {
    checkFactNames(contribution.sessionFacts ?? {}, label)
    for (const name of Object.keys(contribution.sessionFacts ?? {})) claim(facts, 'session fact', name, label)
    for (const page of contribution.pages ?? []) claim(pages, 'page', page.toModel().name, label)
    for (const dialog of contribution.dialogs ?? []) claim(dialogs, 'dialog', dialog.toModel().name, label)
    for (const name of Object.keys(contribution.functions ?? {})) claim(functions, 'function', name, label)
    for (const name of Object.keys(contribution.frames ?? {})) claim(frames, 'frame', name, label)
  }
}

/**
 * The config with what `plugins` add, in their order: each sees the app's own config, its parsed settings and `env`.
 * Two plugins of one name, settings a plugin's schema refuses, a name the app or another plugin already uses, and an
 * addition to a resource or field the app does not have stop startup, naming where they came from.
 */
export const applyServerPlugins = (config: PluggableConfig, plugins: readonly EnabledServerPlugin[], env: Readonly<Record<string, string | undefined>>): PluggedConfig => {
  const { resources: _, frames: __, ...own } = config
  if (plugins.length === 0) return { ...own, readers: {}, frames: {}, shells: [] }
  const labeled = contributions(config, plugins, env)
  checkNames(config, labeled)
  const models = new Map(config.resources.map((model) => [model.name, model]))
  const readers = pluginReaders(labeled, models)
  const views = [...config.views, ...labeled.flatMap(({ contribution }) => contribution.views ?? [])]
  return {
    views: viewsWithAdditions(views, labeled, models, readers),
    pages: [...config.pages, ...labeled.flatMap(({ contribution }) => contribution.pages ?? [])],
    dialogs: [...config.dialogs, ...labeled.flatMap(({ contribution }) => contribution.dialogs ?? [])],
    functions: Object.assign({}, config.functions, ...labeled.map(({ contribution }) => contribution.functions ?? {})),
    readers,
    frames: Object.assign({}, ...labeled.map(({ contribution }) => contribution.frames ?? {})),
    sessionFacts: Object.assign({}, config.sessionFacts, ...labeled.map(({ contribution }) => contribution.sessionFacts ?? {})),
    shells: labeled.flatMap(({ contribution, label }) => (contribution.shell ? [{ shell: contribution.shell.toShellModel(), label }] : [])),
  }
}

import type { MetaData, SourceStatus } from './meta-data'
import type { SourceMeta } from '@protobase/client'
import type { SourceResult } from './use-source-metas'

// The app's texts with those of its sources' dialogs, in the app's language
const textsOf = (meta: MetaData, ready: readonly SourceMeta[]) => {
  const sourced = ready.flatMap((part) => (part.texts ? [part.texts.messages] : []))
  if (sourced.length === 0) return meta.texts
  return { locale: meta.texts?.locale ?? ready.find((part) => part.texts)!.texts!.locale, messages: Object.assign({}, ...sourced, meta.texts?.messages) as Record<string, string> }
}

/**
 * The app's `/meta` with the resources it draws from its sources: those of every source that is ready, with their views
 * and permissions, as if they were the app's own, its flows' dialogs and their texts (the app's own text wins for a
 * key both have), and how far each source has loaded in `sources`. A source that is
 * loading or cannot be read adds no resources; the app shows its resources as unavailable (see `sourceStatusOf`).
 */
export const withSources = (meta: MetaData, results: readonly SourceResult[]): MetaData => {
  if (results.length === 0) return meta
  const ready = results.flatMap((result) => (result.state === 'ready' ? [result.meta] : []))
  const dialogs = [...(meta.dialogs ?? []), ...ready.flatMap((part) => part.dialogs)]
  const texts = textsOf(meta, ready)
  const sources = results.map((result): SourceStatus => (result.state === 'error' ? { source: result.source, state: 'error', error: result.error } : { source: result.source, state: result.state }))
  return {
    ...meta,
    resources: { ...meta.resources, ...Object.fromEntries(ready.flatMap((part) => part.resources.map((model) => [model.name, model]))) },
    views: { ...meta.views, ...Object.fromEntries(ready.flatMap((part) => part.views.map((view) => [view.resource, view]))) },
    permissions: { ...meta.permissions, ...Object.assign({}, ...ready.map((part) => part.permissions)) },
    ...(dialogs.length > 0 && { dialogs }),
    ...(texts && { texts }),
    sources,
  }
}

/** The source the app draws `resource` from, with how far it has loaded; `undefined` for a resource of the app's own. */
export const sourceStatusOf = (meta: MetaData, resource: string) => meta.sources?.find((status) => status.source.resources.includes(resource))

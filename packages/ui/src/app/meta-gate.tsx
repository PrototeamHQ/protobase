import { useContext, useMemo, type ReactNode } from 'react'
import { isApiError, routedClient } from '@protobase/client'
import { ClientProvider, useClient, useSourceClients } from '../data/api-provider'
import { MetaContext } from '../data/meta-context'
import { allowEverything, type MetaData } from '../data/meta-data'
import { useMeta } from '../data/use-meta'
import { sourceOfResource, sourceRouting, textsRouting } from '../data/source-routing'
import { useSourceMetas } from '../data/use-source-metas'
import { withSources } from '../data/with-sources'
import { AppLocale } from '../locale/app-locale'
import { AppTexts } from './pages/app-texts'
import { ResourceOriginContext } from './pages/in-resource'
import { cn } from '../lib/cn'
import { revealLate } from '../primitives/skeleton'
import { Spinner } from '../primitives/spinner'
import { withTranslatedViews } from './built-in-views/translated-views'
import { HoldSplash } from './splash-hold'
import { text } from './meta-gate-messages'

export const useAdminMeta = () => {
  const meta = useContext(MetaContext)
  if (!meta) throw new Error('useAdminMeta must be used inside MetaGate')
  return meta
}

const Notice = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex h-full min-h-48 flex-1 items-center justify-center p-8">
    <div className="max-w-md text-center">
      <h1 className="text-base font-semibold">{title}</h1>
      <p className="mt-1 text-muted-foreground">{children}</p>
    </div>
  </div>
)

/**
 * Draws the resources of the app's sources as its own: reads each source's `/meta`, merges what is ready into the app's,
 * translates the texts of the built-in views into the app's language (see `withTranslatedViews`), and gives what is below a client that sends each resource's calls to the API that serves it.
 * Each resource's content reads the texts of that API and leads nowhere out of it (see `InResource`). The app does not
 * wait for a source; its resources join when it has loaded.
 */
const WithSources = ({ meta, children }: { meta: MetaData; children: ReactNode }) => {
  const own = useClient()
  const clientOf = useSourceClients()
  const declared = useMemo(() => (meta.sources ?? []).map((status) => status.source), [meta.sources])
  const results = useSourceMetas(declared, clientOf)
  const merged = useMemo(() => withSources(meta, results), [meta, results])
  const routing = useMemo(() => {
    const resourceClient = sourceRouting(declared, clientOf)
    return { client: routedClient(own, resourceClient), resourceClient }
  }, [declared, own, clientOf])
  const originOf = useMemo(() => {
    const ready = new Map(merged.sources?.flatMap((status) => (status.state === 'ready' ? [[status.source.url, status.texts] as const] : [])))
    const sourceOf = sourceOfResource(declared)
    const textsOf = textsRouting(declared, merged.texts, (source) => ready.get(source.url))
    return (resource: string) => ({ source: sourceOf(resource), texts: textsOf(resource) })
  }, [declared, merged])
  return (
    <ClientProvider client={routing.client} resourceClient={routing.resourceClient}>
      <AppLocale locale={meta.locale}>
        <AppTexts.Provider value={merged.texts}>
          <ResourceOriginContext.Provider value={originOf}>
            <TranslatedMeta meta={merged}>{children}</TranslatedMeta>
          </ResourceOriginContext.Provider>
        </AppTexts.Provider>
      </AppLocale>
    </ClientProvider>
  )
}

// Below `AppLocale`, which draws it anew when the language changes, so the built-in views read the language it sets.
const TranslatedMeta = ({ meta, children }: { meta: MetaData; children: ReactNode }) => {
  // `[meta]` is enough: `AppLocale` renders its children under `key={active}`, so a language switch remounts this
  // component and the memo runs again in the new language.
  const translated = useMemo(() => withTranslatedViews(meta), [meta])
  return <MetaContext.Provider value={translated}>{children}</MetaContext.Provider>
}

/**
 * Renders its children once `/meta` has loaded, with the resources of the app's sources as they load, and keeps them
 * when a later read of it fails. The sources' layer is always there, also without sources, so `/meta` gaining or
 * losing them never draws the app anew.
 */
export const MetaGate = ({ children }: { children: ReactNode }) => {
  const meta = useMeta()
  if (meta.isPending) {
    return (
      <div className={cn('flex h-full min-h-48 items-center justify-center gap-2 text-muted-foreground', revealLate)}>
        <HoldSplash />
        <Spinner /> {text('loading')}
      </div>
    )
  }
  // A read that fails once the app has a `/meta`, such as on focus or a replica's poll, keeps the app as it is
  if (meta.data === undefined) {
    return <Notice title={text('cannotReach')}>{isApiError(meta.error) ? meta.error.message : text('noAnswer')}</Notice>
  }
  return <WithSources meta={meta.data}>{children}</WithSources>
}

export { Notice }

/** What the signed-in user may do with a resource; everything when the server does not say. */
export const usePermissions = (resource: string) => useAdminMeta().permissions[resource] ?? allowEverything

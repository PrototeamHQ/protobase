import { namespaceTexts, readerTexts, textsLanguage, translatedPage, translatedResource, translatedView } from './meta-texts'
import type { ReaderTexts } from '@protobase/layout'
import { prunePage, type DialogModel, type PageModel } from '@protobase/layout'
import { pickView, type ActionModel, type BottomBarItemModel, type ReaderValues, type ResourceModel, type SignInViewModel, type UserMenuItemModel, type UserMenuModel, type ViewModel } from '@protobase/schema'
import { bottomBarFor, pickLocale, withLookups, type Locale } from '@protobase/schema/internal'
import { activeRole } from './active-role'
import { seesAssistant } from './assistant/assistant-settings'
import type { Deps } from './deps'
import { browserAnalytics, type BrowserAnalytics } from './consent/browser-analytics'
import type { BrowserReportingSettings } from './error-reporting/error-reporting-settings'
import { sha256Hex, stableJson } from './hash'
import type { MapSettings } from './maps/map-settings'
import { metaModel } from './meta-model'
import { withCurrentTenant } from './nav-tenant'
import { protobaseVersion } from './protobase-version'
import type { ReplicaState } from './replica/replica-state'
import { messages } from './locale/messages'
import { requestAccess, writeOnlyFields } from './request-access'
import { seesRuntime } from './runtime/runtime-settings'
import { sourcesFor, type SourceRef } from './sources/source-settings'
import type { Session } from './types'
import { readerOf } from './reader-values'
import { callerShell, shellPages, type CallerShell } from './shell/caller-shell'
import { openedDialogNames } from './no-record-actions/action-checks'
import { placedActionNames, servedNoRecordActions } from './no-record-actions/served-actions'
import { prunePageDestinations, pruneView } from './view-access'
import { withRecordBlocks } from './view-blocks'
import { createModel, withCreatePage } from './view-create-page'
import { withNavRow } from './view-nav-row'
import { withCardTrees } from './view-card-trees'
import { withListPage } from './view-list-pages'
import { withRecordPage } from './view-record-pages'
import { withFrameFallbacks } from './view-frame-fallbacks'
import { dialogWithoutHiddenSlots, pageWithoutHiddenSlots, shellWithoutHiddenSlots, viewWithoutHiddenSlots } from './served-slots'
import { openedDialogs, servedDialogs, withServedFlows } from './meta-flows'
import { deleteBlockers, type DeleteBlockers } from './delete-blockers'
import { callerFrames, type MetaFrame } from './meta-frames'

/** A document of a resource: its media type, the extension of its file's name, and its `filename` template. */
export type MetaDocument = { name: string; type: string; extension: string; filename?: string }

// The documents of the resources the caller may read
const callerDocuments = (deps: Deps, readable: readonly string[]) =>
  Object.fromEntries(readable.flatMap((resource) => {
    const served = deps.documents?.get(resource)
    if (!served) return []
    return [[resource, [...served.values()].map(({ model, renderer }): MetaDocument => ({ name: model.name, type: renderer.type, extension: renderer.extension, ...(model.filename !== undefined && { filename: model.filename }) }))]]
  }))

export type ResourcePermissions = {
  read: boolean
  create: boolean
  update: boolean
  delete: boolean
  /** Operations allowed only for some records: a row filter (`.own`) or a record-level rule decides. */
  conditional: Array<'create' | 'update' | 'delete'>
}

export type CallerMeta = {
  /** The app's name, which ends the admin app's tab titles. */
  appName: string
  /** The Protobase version the server runs: the admin app offers a reload when it changes under an open page. */
  protobaseVersion: string
  /** The app's own icon, its favicon's path, when the project has one: the sidebar's logo draws it beside the name. */
  appIcon?: string
  resources: ResourceModel[]
  views: ViewModel[]
  /** The composed pages the caller may open, without the elements that name what they cannot see or do. */
  pages: PageModel[]
  /** The dialogs the caller's flows open, once per resource whose flows open each, and once without one for the shell's flows, pruned as the pages are. */
  dialogs?: DialogModel[]
  /** The caller's account page, at `/-/account`, when they are signed in, pruned as the pages are. */
  account?: PageModel
  permissions: Record<string, ResourcePermissions>
  /** For the resources the caller may delete whose records foreign keys can keep from being deleted: what points at them. */
  deleteBlockers?: Record<string, DeleteBlockers>
  /** With `deleteBlockers`: how many operations one batch write takes, so a delete knows up front whether its records fit. */
  maxBatchOperations?: number
  /** What the session says of the caller, which the conditions of their pages read as `@user.id`, `@user.roles` and `@user.organization_id`. */
  reader: ReaderValues
  /** The app's shell as the caller sees it: its top bar's and banner's trees and its own actions, when any is left for them. */
  shell?: CallerShell
  /** The user menu with the resources the caller cannot see left out. */
  userMenu?: UserMenuModel
  /** For a visitor who is not signed in, the resources they cannot see whose view tells them what signing in gives. */
  signIn?: SignInViewModel[]
  /** The bottom bar naming the caller's active role, without the resources and pages they cannot see. */
  bottomBar?: { label: string; items: BottomBarItemModel[] }
  /** The assistant backend, for a caller with the `admin` or `ai` role when there is one: an absolute URL, or the built-in one's path. */
  assistant?: { url: string }
  /** The runtime updates endpoint, for a caller with the `admin` role when the app has one. */
  runtime?: { url: string }
  /** Where the admin app sends its errors, when the app reports them: the DSN is public, as in any browser app. */
  errorReporting?: BrowserReportingSettings
  /** The schemes of other apps a link may open, such as `cursor`, when the app declares any. */
  linkSchemes?: readonly string[]
  /**
   * Session recording, for a signed-in caller when the app records the sessions of people who consented
   * (`auth.analytics`): the PostHog project, whose key is public as in any browser app, and the deployment's consent
   * page. The shell records only once the session's user has consent.
   */
  analytics?: BrowserAnalytics
  /** The map style the admin app draws its maps with, and the layers they may switch to, when the app has one: public, as the tiles are. */
  maps?: MapSettings
  /**
   * With notifications: `bell` when the shell draws the bell, which `ui: false` turns off, and the VAPID public key
   * browsers subscribe for Web Push with, when the app's notifications deliver to browsers: public, as any VAPID key is.
   */
  notifications?: { bell?: true; webPushKey?: string }
  /** With `status: {}`: people set their own status, and see the statuses of those they share an organization with. */
  status?: true
  /**
   * On a read replica: how its replication stands, and, while it is behind or disconnected, when the newest change it
   * has was made on the primary, so the admin app says its data is outdated.
   */
  replica?: ReplicaState
  /** With `calls`: the app's calls ring people, on any page they have open, through the relay, or on a poll without it. */
  calls?: true
  /**
   * With `realtime.relay`: the resources whose changes the relay notices on its channels, which pages hear of from it,
   * those whose records' calls it carries, the others' going on their own channels, and, with its presence, the
   * resource and fields pages read who is online, away or offline from.
   */
  relay?: { resources: string[]; calls: string[]; presence?: { resource: string; user: string; status: string; at: string } }
  /** The language the admin app's screens are in, when the app sets one for everyone. */
  locale?: Locale
  /** With the app's translations: the reader's language of them and the messages their pages' `<Trans>` elements name. */
  texts?: ReaderTexts
  /** The hosts besides the app's own whose images the admin app draws with the page's referrer, when there are any. */
  files?: { trustedHosts: string[] }
  /** The documents of the resources the caller may read, by resource: what `?document=<name>` opens in a viewer. */
  documents?: Record<string, MetaDocument[]>
  /** The other APIs whose resources the admin app draws for the caller: those for everyone, and those for one of their roles. */
  sources?: SourceRef[]
  /** The pages of the frame elements the caller's pages, views and dialogs draw, by name. */
  frames?: Record<string, MetaFrame>
}

// What a visitor is told about a resource: what its view calls it, its icon, where it sits in the sidebar without its recent
// records, and its prompt.
const signInView = (view: ViewModel | undefined): SignInViewModel[] => {
  if (!view?.signIn) return []
  const { recent: _recent, ...nav } = view.nav ?? {}
  return [{ resource: view.resource, ...(view.names && { names: view.names }), ...(view.icon && { icon: view.icon }), ...(view.nav && { nav }), signIn: view.signIn }]
}

const createPageText = messages('create-page')

const modelsHash = (deps: Deps) => sha256Hex(stableJson(deps.registry.entries.map((entry) => entry.model))).then((hash) => hash.slice(0, 32))

/**
 * `/meta` as one caller sees it: the resources they can do anything with, each as the restricted model (hidden fields
 * absent, `readOnly` unless writable, write-only ones marked), the view for their roles with hidden fields pruned, what they may do, and the
 * user menu and their bottom bar without the resources they cannot see. A visitor also gets the prompts of the resources
 * they could use once signed in, which keep their place in the bottom bar and the user menu.
 * The ETag hashes all of it, so it differs per user and per roles.
 */
export const createMeta = (deps: Deps, appName: string, appIcon?: string, relay?: CallerMeta['relay']) => {
  const base = modelsHash(deps)

  const forCaller = async (session: Session, preferred: readonly string[] = []) => {
    const accesses = await Promise.all(deps.registry.entries.map((entry) => requestAccess(deps, entry, session)))
    const visible = accesses.filter((access) => Object.values(access.resolved.operations).some(Boolean))
    // Sensitive fields are in the models and views, so the record page can offer to reveal them, but nowhere data is listed
    const listed = Object.fromEntries(visible.map((access) => [access.entry.name, access.model]))
    // A visitor is told what signing in gives about the resources they cannot see whose view says (`.signIn(...)`)
    const signIn = session.anonymous ? accesses.filter((access) => !visible.includes(access)).flatMap((access) => signInView(pickView(deps.views, session.user.roles, access.entry.name))) : []
    const prompted = new Set(signIn.map((entry) => entry.resource))
    const picked = visible.flatMap((access) => {
      const view = pickView(deps.views, session.user.roles, access.entry.name)
      return view ? [{ access, view }] : []
    })
    const createPages = new Set(picked.filter(({ view }) => view.create).map(({ view }) => view.resource))
    const creatable = Object.fromEntries(visible.map(({ entry, resolved }) => [entry.name, resolved.operations.create ? resolved.writableFields.create : []]))
    const pickedViews = picked.map(({ access, view }) =>
      withCurrentTenant(pruneView(view, access.readable, listed, prompted, createPages, new Set(writeOnlyFields(access)), creatable), access.model.tenant, session.tenant))
    const functions = (name: string) => deps.functionGates?.[name]?.(session) ?? false
    const permissions = Object.fromEntries(visible.map(({ entry, resolved }) => [entry.name, { create: resolved.operations.create, update: resolved.operations.update }]))
    const pruned = servedDialogs(deps.dialogs ?? [], pickedViews, { createPages, models: listed, permissions, functions })
    const views = pickedViews.map((view) => withServedFlows(view, listed[view.resource], pruned, functions))
    const recordDialogs = openedDialogs(pruned, views)
    const reader = readerOf(session, deps.sessionFacts)
    const callerAccess = {
      reader,
      createPages,
      models: listed,
      permissions,
      actions: (resource: string) => new Set(views.find((view) => view.resource === resource)?.actions.map((action) => action.name) ?? []),
      functions,
    }
    const shellParts = deps.shell ? callerShell(deps.shell, callerAccess, (deps.dialogs ?? []).map(({ dialog }) => dialog)) : undefined
    const shell = shellParts?.shell
    // The shell's flows open theirs on no record, served beside the records' own
    const dialogs = [...recordDialogs, ...(shellParts?.dialogs ?? [])]
    // A page's own actions the caller may use, which its tree's Actions place, and the dialogs they open on no record
    const servedPage = (page: PageModel): PageModel[] => {
      if (!page.actions) return [prunePage(page, session.user.roles, callerAccess) ?? []].flat()
      const served = servedNoRecordActions(page.actions, callerAccess, (deps.dialogs ?? []).map(({ dialog }) => dialog), true)
      const pruned = prunePage({ ...page, actions: served.actions }, session.user.roles, { ...callerAccess, pageActions: new Set(served.actions.map((action) => action.name)) })
      if (!pruned) return []
      // Only the dialogs of the actions the page still places, once it is served at all
      const placed = placedActionNames(pruned.tree)
      const opened = openedDialogNames(served.actions.filter((action) => placed.has(action.name)))
      for (const dialog of served.dialogs) if (opened.has(dialog.name) && !dialogs.some((entry) => entry.name === dialog.name && entry.resource === undefined)) dialogs.push(dialog)
      return [served.actions.length > 0 ? pruned : (({ actions: _, ...rest }) => rest)(pruned)]
    }
    const pages = deps.pages.flatMap(servedPage)
    // A block tree's own actions the caller may use, and the dialogs they open on no record
    // `{{@root.<field>}}` in their calls reads the record page's own record, as the caller sees its resource
    const blockActions = (actions: readonly ActionModel[], resource: string) => {
      const served = servedNoRecordActions(actions, callerAccess, (deps.dialogs ?? []).map(({ dialog }) => dialog), true, listed[resource])
      for (const dialog of served.dialogs) if (!dialogs.some((entry) => entry.name === dialog.name && entry.resource === undefined)) dialogs.push(dialog)
      return served.actions
    }
    // Lookups read as fields of their record, as the caller's own models hold them
    const allModels = Object.fromEntries(deps.registry.entries.map((entry) => [entry.name, withLookups(entry.model)]))
    // What every served tree empties: the `{{slot}}`s of fields the caller may not read
    const slotModels = { all: allModels, readable: listed }
    const withBlocks = views.map((view) =>
      viewWithoutHiddenSlots(withFrameFallbacks(withListPage(withRecordPage(withCardTrees(withNavRow(withRecordBlocks(view, callerAccess, blockActions), callerAccess), callerAccess, allModels), callerAccess, allModels), slotModels), callerAccess, allModels), slotModels))
    const pageNames = new Set(pages.map((page) => page.name))
    // Only someone signed in has an account to show
    const account = deps.account && !session.anonymous ? servedPage(deps.account)[0] : undefined
    // The app's own texts in the reader's language: the messages their trees name, and the labels and page titles in it
    const language = textsLanguage(deps.translations, preferred, deps.locale)
    const texts = deps.translations && language ? readerTexts(deps.translations, language, [...pages, ...(account ? [account] : []), ...shellPages(shell)], withBlocks, dialogs) : undefined
    const shownPages = texts ? pages.map((page) => translatedPage(page, texts)) : pages
    const translatedViews = deps.translations && language ? withBlocks.map((view) => translatedView(view, deps.translations!, language)) : withBlocks
    // The create form from the translated view, so the default one's sections read as the view's do, in the reader's language
    const createText = createPageText(deps.locale ?? pickLocale(preferred))
    const createModels = Object.fromEntries(visible.map((access) => [access.entry.name, createModel(access)]))
    const shownViews = translatedViews.map((view) => withCreatePage(view, callerAccess, createModels, { details: createText('details'), otherFields: createText('otherFields') }))
    const shown = (item: UserMenuItemModel | BottomBarItemModel) =>
      item.kind === 'link' || item.kind === 'search' || (item.kind === 'resource' ? visible.some((access) => access.entry.name === item.resource) || prompted.has(item.resource) : pages.some((page) => page.name === item.page))
    const bar = bottomBarFor(deps.bottomBars, activeRole(session))
    const barItems = bar?.items.filter(shown) ?? []
    const sources = sourcesFor(deps.sources, session.user.roles)
    const replica = deps.replica?.state()
    const documents = callerDocuments(deps, visible.filter(({ resolved }) => resolved.operations.read).map(({ entry }) => entry.name))
    const deletable = visible.filter(({ resolved }) => resolved.operations.delete).map(({ model }) => model)
    // From the foreign keys read as the server started, trimmed to what this caller may delete and list
    const blockers = deps.foreignKeys && deletable.length > 0 ? deleteBlockers(deps.foreignKeys, deletable, visible.map(({ model, resolved }) => ({ model, list: resolved.operations.list }))) : {}
    const frames = callerFrames({ pages, account, views: withBlocks, dialogs, shell }, deps.frames, deps.pluginFrames)
    const body: CallerMeta = {
      appName,
      protobaseVersion,
      ...(appIcon && { appIcon }),
      resources: visible.map((access) => (deps.translations && language ? translatedResource(metaModel(access), deps.translations, language) : metaModel(access))),
      views: shownViews.map((view) => prunePageDestinations(view, pageNames)),
      pages: shownPages.map((page) => pageWithoutHiddenSlots(page, slotModels)),
      ...(dialogs.length > 0 && { dialogs: dialogs.map((dialog) => dialogWithoutHiddenSlots(dialog, slotModels)) }),
      ...(account && { account: pageWithoutHiddenSlots(texts ? translatedPage(account, texts) : account, slotModels) }),
      reader,
      permissions: Object.fromEntries(visible.map(({ entry, resolved, full }) => [entry.name, {
        read: resolved.operations.read || resolved.operations.list,
        create: resolved.operations.create,
        update: resolved.operations.update,
        delete: resolved.operations.delete,
        conditional: (['create', 'update', 'delete'] as const).filter((op) => resolved.operations[op] && (resolved.recordChecks.includes(op) || resolved.rowFilter[op] !== undefined || (full.parents?.length ?? 0) > 0)),
      } satisfies ResourcePermissions])),
      ...(Object.keys(blockers).length > 0 && { deleteBlockers: blockers, maxBatchOperations: deps.maxBatchOperations }),
      ...(signIn.length > 0 && { signIn }),
      ...(shell && { shell: shellWithoutHiddenSlots(shell, slotModels) }),
      ...(deps.userMenu && { userMenu: { items: deps.userMenu.items.filter(shown) } }),
      ...(bar && barItems.length > 0 && { bottomBar: { label: bar.label, items: barItems } }),
      ...(deps.assistant && seesAssistant(session.user.roles) && { assistant: { url: deps.assistant } }),
      ...(deps.runtime && seesRuntime(session.user.roles) && { runtime: { url: deps.runtime } }),
      ...(deps.errorReporting && { errorReporting: deps.errorReporting }),
      ...(deps.linkSchemes && deps.linkSchemes.length > 0 && { linkSchemes: deps.linkSchemes }),
      ...(deps.analytics && !session.anonymous && { analytics: browserAnalytics(deps.analytics) }),
      ...(deps.maps && { maps: deps.maps }),
      ...((deps.bell || deps.webPushKey) && { notifications: { ...(deps.bell && { bell: true as const }), ...(deps.webPushKey && { webPushKey: deps.webPushKey }) } }),
      ...(deps.status && { status: true as const }),
      ...(deps.calls && { calls: true as const }),
      ...(replica && { replica }),
      ...(relay && { relay }),
      ...(deps.locale && { locale: deps.locale }),
      ...(texts && { texts }),
      ...(deps.files && deps.files.trustedHosts.length > 0 && { files: { trustedHosts: deps.files.trustedHosts } }),
      ...(sources.length > 0 && { sources }),
      ...(Object.keys(documents).length > 0 && { documents }),
      ...(Object.keys(frames).length > 0 && { frames }),
    }
    return { body, etag: `"${(await sha256Hex(stableJson(body))).slice(0, 32)}"` }
  }

  /**
   * The X-Meta-Version header: the models, the Protobase version, so the admin app reads `/meta` again on the first
   * answer after an upgrade, and the roles the access depends on, so a role change moves it.
   */
  const version = async (roles: readonly string[], preferred: readonly string[] = []) =>
    (await sha256Hex(`${await base}|${protobaseVersion}|${[...roles].sort().join(',')}|${textsLanguage(deps.translations, preferred, deps.locale) ?? ''}`)).slice(0, 32)

  /**
   * One namespace of the app's texts, all its messages, in the reader's language, which the app's own components read
   * with `useTranslation(ns)`; `undefined` when the app's texts have no such namespace.
   */
  const namespace = (name: string, preferred: readonly string[] = []) => {
    const language = textsLanguage(deps.translations, preferred, deps.locale)
    return deps.translations && language ? namespaceTexts(deps.translations, language, name) : undefined
  }

  return { forCaller, version, namespace }
}

export type Meta = ReturnType<typeof createMeta>

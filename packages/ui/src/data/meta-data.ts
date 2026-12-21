import type { AppTexts, DeleteBlockers, MapLayerModel, MetaFrame, MetaShell, PluginRef, ReplicaState, ResourcePermissions, SourceRef } from '@protobase/client'
import type { DialogModel, PageModel } from '@protobase/layout'
import type { BottomBarModel, ReaderValues, ResourceModel, SignInViewModel, UserMenuModel, ViewModel } from '@protobase/schema'
import type { Locale } from '@protobase/schema/internal'

export type MetaData = {
  etag: string
  /** The app's name, which ends the tab titles. */
  appName: string
  /** The Protobase version the server ran when this `/meta` was read. */
  protobaseVersion?: string
  /**
   * Set once the server runs another Protobase version than the page started with: `to` is that version, when the server
   * names one. The page keeps this `/meta` and stops reading it until it is reloaded (see `keepOnVersionChange`).
   */
  versionChange?: { to?: string }
  /** The path of the app's own icon, when the project has one, which the sidebar's logo draws. */
  appIcon?: string
  resources: Record<string, ResourceModel>
  views: Record<string, ViewModel>
  /** Composed pages by name. */
  pages: Record<string, PageModel>
  /** The dialogs the user's flows open, each on the resource whose flow opens it (see `FlowDialog`). */
  dialogs?: DialogModel[]
  /** The signed-in user's account page, at `/-/account` (see `AccountPage`). */
  account?: PageModel
  permissions: Record<string, ResourcePermissions>
  /** By resource the user may delete, what can keep its records from being deleted (see `useDeleteFlow`). */
  deleteBlockers?: Record<string, DeleteBlockers>
  /** How many operations one batch write takes, sent with `deleteBlockers`: the most records one delete removes with the record. */
  maxBatchOperations?: number
  /** The app's shell for the user: top-bar and banner trees and the app's own actions (see `ShellSlots`). */
  shell?: MetaShell
  userMenu?: UserMenuModel
  /** For a visitor, the resources they could use once signed in, by name, with what to tell them (see `SignInPrompt`). */
  signIn?: Record<string, SignInViewModel>
  /** The tabs of the user's bottom bar on phones, when one names their active role. */
  bottomBar?: Omit<BottomBarModel, 'roles'>
  /** The assistant backend, when the app has one and the user has the admin or ai role. */
  assistant?: { url: string }
  /** The runtime updates endpoint, when the app has one and the user has the admin role. */
  runtime?: { url: string }
  /** The error tracker the app sends its errors to, when the app reports them (see `startErrorReporting`). */
  errorReporting?: { dsn: string; environment?: string; release?: string; tags?: Record<string, string> }
  /** The schemes of other apps a link may open, such as `cursor`, which the app declares. */
  linkSchemes?: string[]
  /** Session recording for people who consented, and the deployment's consent page, for someone signed in (see `useSessionRecording`). */
  analytics?: { posthog: { key: string; host: string }; consentUrl?: string }
  /** The map style the app's maps are drawn with, and the layers they may switch to, when the app has one (see `MapSection`). */
  maps?: { style: string; layers?: MapLayerModel[] }
  /** Whether the top bar draws the notification bell: the app has notifications and their `ui` is not false (see `ShellBell`). */
  bell?: boolean
  /** Whether people set their own status and see those they share an organization with (see `useStatuses`). */
  status?: boolean
  /** Whether the app has calls, which ring people on any page they have open (see `CallRings`). */
  calls?: boolean
  /**
   * With the app's realtime relay: the resources whose changes it notices, which pages hear of from it (see
   * `RelayProvider`), those whose records' calls it carries (see `useRecordCalls`), and, with its presence, the
   * resource and fields who is online, away or offline is read from.
   */
  relay?: { resources: string[]; calls?: string[]; presence?: { resource: string; user: string; status: string; at: string } }
  /** The language the app's screens are in for everyone, when it sets one (see `AppLocale`). */
  locale?: Locale
  /** What the session says of the user, which conditions read as `@user.id`, `@user.roles` and `@user.organization_id` (see `useStackConditions`). */
  reader?: ReaderValues
  /** The app's own texts in the user's language, the messages their pages' `<Trans>` elements name (see `AppTexts`). */
  texts?: { locale: string; messages: Record<string, string> }
  /** The hosts besides the app's own whose images are drawn with the page's referrer (see `FileImage`). */
  files?: { trustedHosts: string[] }
  /** The documents of the resources the user may read, by resource, which a record's `?document=` opens (see `viewedDocument`). */
  documents?: Record<string, Array<{ name: string; type: string; extension: string; filename?: string }>>
  /** The plugins the app loads for the user (see `PluginGate`). */
  plugins?: PluginRef[]
  /** On a read replica, how its replication stands, which `/meta` is read again for (see `ReplicaNotice`). */
  replica?: ReplicaState
  /** The other APIs the app draws resources from for the user, and how far their `/meta` has loaded (see `withSources`). */
  sources?: SourceStatus[]
  /** The pages of the frame elements the user's pages and views draw, by name (see `FrameElement`). */
  frames?: Record<string, MetaFrame>
}

/**
 * A source of resources and its `/meta`: `ready` once its resources are among the app's, with the source's texts, which
 * its resources read; `error` when it could not be read, the reason in `error`.
 */
export type SourceStatus = { source: SourceRef; state: 'loading' } | { source: SourceRef; state: 'ready'; texts?: AppTexts } | { source: SourceRef; state: 'error'; error: Error }

export const allowEverything: ResourcePermissions = { create: true, update: true, delete: true, conditional: [] }

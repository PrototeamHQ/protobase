import { NativePushTap } from '../notifications/push/native-push-tap'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AssistantClient, AuthSession, Client, RuntimeClient } from '@protobase/client'
import { accountMenuItems, accountPath, readAccountPath, signInPolicyPath } from '../account/account-pages'
import { useAccountPage } from '../account/use-account-page'
import { connectRoute } from '@protobase/schema'
import { AppShell, type SidebarMode } from '../app-shell'
import { ApiProvider } from '../data/api-provider'
import { createQueryPersistence } from '../data/start-cache/query-persistence'
import { useRestoredState } from '../data/start-cache/restored-state'
import { StartCacheProvider, useStartCache, type StartCache } from '../data/start-cache/start-cache'
import { AuthGate, AuthProvider, isAdmin, userToShell, useAuth } from '../auth'
import { AuthLocale } from '../auth/auth-locale'
import { cacheOwner } from '../auth/cache-owner'
import { keepsStartCache } from '../auth/start-session'
import { useSignInAddress } from '../auth/use-sign-in-address'
import { useLiveUpdates } from '../data/use-live-updates'
import { useOpenedRecord } from '../data/use-record'
import { useFormAddress } from '../forms/use-form-address'
import { useGuestCallAddress } from '../calls/guest-call-link'
import { humanize } from '../live/naming'
import { ThemeProvider, useTheme } from '../theme/theme-provider'
import { setFallbackLocale } from '../locale/active-locale'
import type { Locale } from '@protobase/schema/internal'
import { ToastProvider } from '../toasts'
import { AssistantButton } from './assistant-button'
import { bottomBarFromMeta, bottomBarSearch } from './bottom-bar-from-meta'
import { breadcrumbFor } from './breadcrumb-for'
import { documentTitle, titleParts, useDocumentTitle } from './document-title'
import { startErrorReporting } from './error-reporting'
import { useSessionRecording } from './session-recording/use-session-recording'
import { MetaGate, Notice, useAdminMeta } from './meta-gate'
import { usePresence } from '../presence/presence'
import { PresenceProvider } from '../presence/presence-provider'
import { RelayProvider } from '../relay/relay-provider'
import { firstOrganizationPath, invitationsPath, isFirstOrganizationPath, managesOrganization, membersPath, organizationMenuItems, organizationPageTitle, organizationPath, organizationsPath } from '../organizations/organization-paths'
import { useOrganizationText } from '../organizations/organization-word'
import { useSidebarInvite } from '../organizations/sidebar-invite'
import { reopenIn, useOrganizations } from '../organizations/use-organizations'
import { actingUser } from '../roles/acting-user'
import { useActiveRole } from '../roles/use-active-role'
import { viewOfList } from '@protobase/schema/internal'
import { navFromMeta, navItemId } from './nav-from-meta'
import { useStartAddress } from './use-start-address'
import { pageTabs, shownPageTab } from './pages/page-tabs'
import { CustomBoundary } from './pages/custom-boundary'
import { TreeRendering } from './pages/render-node'
import { ProjectLogo } from './project-logo'
import { ShellBell } from './shell-bell'
import { ProjectUiContext, useProjectUi, type ProjectUi } from './pages/project-ui'
import type { PluginLoader } from '../plugins/load-plugin'
import { PluginGate, usePluginsOff } from '../plugins/plugin-gate'
import { PluginSourceProvider, type PluginSource } from '../plugins/plugin-source'
import { PluginNotice } from '../plugins/plugin-notice'
import { RefreshMark } from './refresh-mark'
import { SignedOutApiProvider } from './signed-out-api'
import { StepUpPrompt } from './step-up-prompt'
import { ConnectPopupReturn } from './create/blocks/connect-popup-return'
import { useLeaveForServerPath } from './server-path-return'
import { RecordTitles, useRecordTitle } from './titles/record-titles'
import { SourceNotice } from './source-notice'
import { sourceStatusOf } from '../data/with-sources'
import { useGlobalSearch } from './search/use-global-search'
import { useSidebarNoticeShown } from '../app-shell/sidebar-notice'
import { NewVersionBanner } from './new-version/new-version-banner'
import { NewVersionButton } from './new-version/new-version-button'
import { NewVersionToast } from './new-version/new-version-toast'
import { Router, useRouter } from './router'
import { InResource } from './pages/in-resource'
import { preloadPages, AccountPage, AssistantPanel, CallRings, ComposedPage, ConnectRoute, CreateRoute, FirstOrganizationPage, GuestCallPage, InvitationsPage, ListPage, MembersPage, OrganizationPage, OrganizationsPage, PublicFormPage, RecordPage, RuntimeUpdateButton, SignInPolicyPage } from './lazy-routes'
import { StaffBanner } from './staff-banner'
import { ReplicaNotice } from './replica-notice/replica-notice'
import { useNavRecent } from './use-nav-recent'
import { useAppAddress, type CurrentAddress } from './use-app-address'
import { userMenuFromMeta } from './user-menu-from-meta'
import { text as appText } from './messages'
import { Dialog } from '../primitives/dialog'
import { Button } from '../primitives/button'
import { tellSignedOut } from '../app-shell/signed-out'
import type { NativeBridge } from './native-auth-fetch'
import { appLiveUpdater } from './live-update/app-live-updater'
import { sessionPageKeeper } from './live-update/kept-page'
import { LiveUpdateProvider } from './live-update/live-update-provider'
import { updateAfterSignIn } from './live-update/sign-in-update'
import { nativeSplash } from './native-splash'
import { createSplashHold, SplashHoldProvider } from './splash-hold'
import { tellUiReady } from './ui-ready'
import { removeStartScreen } from './start-screen'
import { nativeTabBar, NativeTabBarContext } from '../app-shell/native-tab-bar'
import { nativeEdgeSwipe, NativeEdgeSwipeContext } from '../app-shell/edge-swipe'
import { menuPagePath, menuPageInstead } from '../app-shell/menu-page'
import { morePageMode } from '../app-shell/more-page'
import { useIsDesktop } from '../lib/use-media-query'
import { LiveUpdateCheck } from './live-update/live-update-check'
import { LiveUpdateResume } from './live-update/live-update-resume'
import { useStatusMenu } from '../status/use-status-menu'
import { useStatuses } from '../status/use-statuses'
import { ShellFrames } from './frames/shell-frames'
import { ShellDataProvider } from './shell-slots/shell-data'
import { useShellReads } from './shell-slots/shell-reads'
import { barActions } from './shell-slots/bar-actions'
import { ShellActions } from './shell-slots/shell-actions'
import { ShellTrees, ShellTreesBanner } from './shell-slots/shell-trees'

export type AppProps = {
  /** Where `/api/v1` lives. Defaults to the current origin. */
  baseUrl?: string
  /** Where the client's sockets connect, when not on `baseUrl`'s origin (see `ClientOptions.socketOrigin`). */
  socketOrigin?: string
  /** A ready-made client, for tests. */
  client?: Client
  /** Ready-made clients of the sources `/meta` names, by their URL, for stories and tests. */
  sources?: Record<string, Client>
  /** Sign-in state for the app; made from `baseUrl`'s origin when omitted. */
  auth?: AuthSession
  /** Path prefix the app is mounted under, for example `/admin`. */
  basePath?: string
  /** Keeps the location in memory instead of the address bar, for Storybook. */
  initialUrl?: string
  workspace?: string
  sidebarMode?: SidebarMode
  /** The project's React code for composed pages: custom components and action handlers (`protobase.ui.tsx`). */
  ui?: ProjectUi
  /** A ready-made client of the assistant backend, for stories and tests; used only when `/meta` names an assistant. */
  assistant?: AssistantClient
  /** A ready-made client of the runtime endpoint, for stories and tests; used only when `/meta` names one. */
  runtime?: RuntimeClient
  /** How the plugins are loaded, for stories and tests; the page's `fetch` and `import()` by default. */
  pluginLoader?: PluginLoader
  /** The plugin source the page made before rendering, with the plugins the start cache names loaded already. */
  pluginSource?: PluginSource
  /** The language the screens are in when the app's `/meta` sets none, such as the browser's (`browserLocale()`); English by default. */
  locale?: Locale
  /** The native bridge of the iOS or Android app (`nativeBridgeOf`): sign-in goes through native HTTP. */
  nativeBridge?: NativeBridge
  /** What the app starts from before the network answers (`loadStartCache`); without it nothing is kept between starts. */
  startCache?: StartCache
}

// The resource or page an address is about, which the sidebar marks; a record's key, which its recent records mark.
const placeOf = (address: CurrentAddress | undefined) => {
  if (address?.kind === 'page') return address.page
  if (address?.kind === 'list') return navItemId(address.resource, address.list)
  return address?.resource
}
const recordOf = (address: CurrentAddress | undefined) => (address?.kind === 'record' ? address : undefined)

const Routes = ({ workspace, sidebarMode, assistant, runtime }: Pick<AppProps, 'workspace' | 'sidebarMode' | 'assistant' | 'runtime'>) => {
  const meta = useAdminMeta()
  const { state, session, signOut, stopStaffSession, organizations: organizationSettings } = useAuth()
  // Signing out asks first; once signed out, a host app around the page hears of it (`signedOutEvent`)
  const [signingOut, setSigningOut] = useState(false)
  const confirmSignOut = async () => {
    setSigningOut(false)
    await signOut()
    tellSignedOut()
  }
  const signIn = useSignInAddress()
  if (state.kind !== 'signed-in' && state.kind !== 'visitor') throw new Error('The shell is only rendered for a signed-in user or a visitor')
  // A visitor browses what the anonymous role reads: no account, roles or organizations, and a "Sign in" link.
  const user = state.kind === 'signed-in' ? state.user : undefined
  const staff = state.kind === 'signed-in' ? state.staff : undefined
  const { path, params, basePath, navigate } = useRouter()
  const { address, go, open, back, backIsHistory } = useAppAddress()
  const place = placeOf(address)
  const shown = recordOf(address)
  const search = useGlobalSearch()
  const theme = useTheme()
  // With organizations, the app works in one at a time; someone in none names or joins their first before anything
  // else, and the shell shows none of the resources, which they cannot read.
  const organizations = useOrganizations(Boolean(organizationSettings && user))
  const current = organizations.current
  const organizationText = useOrganizationText()
  // Only a fresh answer puts someone outside: the start cache may still hold the one from before they made or joined one.
  const outsideOrganizations = Boolean(organizationSettings) && current !== undefined && !current.organization && organizations.fresh
  const organizationsPending = Boolean(organizationSettings && user) && !organizations.error && (current === undefined || (!current.organization && !organizations.fresh))
  const inOrganization = !outsideOrganizations && !organizationsPending
  const recent = useNavRecent(meta, basePath, { resource: shown?.resource, key: shown?.key }, inOrganization)
  // Data from the start cache shows muted, with a spinner by the title, until it is fetched again
  const restored = useRestoredState()
  useLiveUpdates(meta)
  // With `sidebarInvite`, the organization's owners and admins get "Invite people" after the app's entries
  const sidebarInvite = useSidebarInvite(basePath, current)
  const groups = inOrganization ? [...navFromMeta(meta, basePath, recent), ...sidebarInvite.groups] : []
  // The start record is the organization's own: only this page load's answer names it, as the start cache's may be from
  // before a switch; when that answer cannot be read, `/` opens the first sidebar entry.
  const startOrganization = !organizationSettings || !user ? '' : organizations.fresh ? (current?.organization?.id ?? '') : organizations.failed ? null : undefined
  const start = useStartAddress(meta, path === '/' && inOrganization, startOrganization)
  const page = address?.kind === 'page' ? meta.pages[address.page] : undefined

  // The root opens the app's start record, else the first entry of the sidebar; with nothing to open, such as an app
  // with no resources or pages, a signed-in person's account page
  useEffect(() => {
    if (path !== '/' || !inOrganization || start.state === 'resolving') return
    if (start.address) go(start.address, { replace: true })
    else if (user) navigate(accountPath, { replace: true })
  }, [path, inOrganization, start, go, user, navigate])

  const resource = address?.kind === 'page' ? undefined : address?.resource
  // A resource drawn from another API waits for that API's `/meta`, and says so when it cannot be read.
  const drawnFrom = resource ? sourceStatusOf(meta, resource) : undefined
  const view = resource ? viewOfList(meta.views[resource], address?.kind === 'list' ? address.list : undefined) : undefined
  const group = groups.find((entry) => entry.items.some((item) => item.id === place))
  const model = resource ? meta.resources[resource] : undefined
  // Signing in may come back to a path the server serves outside the app's routes: the root, the app's own pages under
  // `/-/`, its pages and its resources are the app's; any other path it loads in full
  const held = path === '/' || path.startsWith('/-/') || (address !== undefined && (address.kind === 'page' ? page !== undefined : model !== undefined))
  const leaving = useLeaveForServerPath(held)
  const record = useOpenedRecord(shown?.resource ?? '', shown?.key ?? '', Boolean(model && shown))
  const titleOf = useRecordTitle()
  const title = model && shown && record.data ? titleOf(model, view, record.data.record, shown.key) : undefined
  // Until the record (or the source it is drawn from) has loaded, its crumb is a skeleton; a failed load falls back to the key.
  const titleLoading = Boolean(shown) && (record.isLoading || drawnFrom?.state === 'loading')
  const { shell } = useProjectUi()
  const Actions = shell?.actions
  const RightPanel = shell?.rightPanel
  // The bell is there when `/meta` names it, for someone signed in as themselves: the history is theirs alone, so staff
  // signed in as them and visitors have none.
  const bell = meta.bell && user && !staff && <ShellBell own={shell?.bell} />
  const shellAnswers = useShellReads(meta.shell?.data)
  // The app's own shell from `/meta`: its top bar's trees and actions, and the banner's trees below the bar
  // and the shell's function reads, which both regions read as `@data.<name>`
  // An action a tree of the shell places, such as in a menu, is no button of the bar's own
  const shellBar = meta.shell?.actions && barActions(meta.shell.actions, [...(meta.shell.topBar ?? []), ...(meta.shell.topBarEnd ?? []), ...(meta.shell.banner ?? [])])
  const shellTop = (meta.shell?.topBar || meta.shell?.actions) && (
    <ShellDataProvider answers={shellAnswers} {...(meta.shell.actions && { actions: meta.shell.actions })}>
      {meta.shell.topBar && <ShellTrees trees={meta.shell.topBar} />}
      {shellBar && shellBar.length > 0 && <ShellActions actions={shellBar} />}
    </ShellDataProvider>
  )
  // What the shell keeps last in the bar, after the browser plugins' own actions too
  const shellTopEnd = meta.shell?.topBarEnd && (
    <ShellDataProvider answers={shellAnswers} {...(meta.shell.actions && { actions: meta.shell.actions })}>
      <ShellTrees trees={meta.shell.topBarEnd} />
    </ShellDataProvider>
  )
  const shellBanner = meta.shell?.banner && (
    <ShellDataProvider answers={shellAnswers} {...(meta.shell.actions && { actions: meta.shell.actions })}>
      <ShellTreesBanner trees={meta.shell.banner} label={meta.appName} />
    </ShellDataProvider>
  )
  // The person's own status, which only they set: staff signed in as them see no item.
  const status = useStatusMenu(Boolean(meta.status && user && !staff))
  // Everyone's statuses, which the members page shows beside their names.
  const statuses = useStatuses().data
  // Who is online or away, from the app's own presence, which the members page shows beside their statuses.
  const presence = usePresence()
  // The assistant is there when `/meta` names one, which it does only for the admin and ai roles.
  const [assistantOpen, setAssistantOpen] = useState(false)
  const assistantUrl = meta.assistant?.url
  const assistantButton = assistantUrl && <AssistantButton open={assistantOpen} onToggle={() => setAssistantOpen(!assistantOpen)} />
  const assistantPanel = assistantUrl && assistantOpen && <AssistantPanel url={assistantUrl} client={assistant} page={params.size > 0 ? `${path}?${params}` : path} onClose={() => setAssistantOpen(false)} />
  // The app's errors go to the error tracker `/meta` names, when the app reports them.
  const errorReporting = meta.errorReporting
  useEffect(() => {
    if (errorReporting) void startErrorReporting(errorReporting)
  }, [errorReporting])
  // Sessions are recorded for someone signed in as themselves whose latest choice accepts it, when the app records them.
  useSessionRecording(meta.analytics && user && !staff ? meta.analytics.posthog : undefined)
  // The update button is there when `/meta` names a runtime endpoint, which it does only for the admin role.
  const runtimeUrl = meta.runtime?.url
  const runtimeButton = runtimeUrl && <RuntimeUpdateButton url={runtimeUrl} client={runtime} />
  // From the moment the server runs another Protobase version than the page started with, until the page reloads: a
  // banner in a full-width sidebar, otherwise the top bar's button beside the toast
  const sidebarBanner = useSidebarNoticeShown(sidebarMode ?? 'text-small')
  const reloadButton = meta.versionChange && !sidebarBanner && <NewVersionButton />
  // The session acts with one role at a time; what the shell shows by role follows it, as the API does.
  const role = useActiveRole(useCallback(() => reopenIn(basePath), [basePath]), Boolean(user))
  const acting = user && actingUser(user, role.current)
  const admin = acting ? isAdmin(acting) : false
  // Admins hear about plugins the app should load but did not, and why
  const pluginsOff = usePluginsOff()
  const organizationPage = organizationSettings && user ? organizationPageTitle(path, organizationText) : undefined
  // The account page, the app's own or the standard one, and its tab, at `/-/account[/<tab>]`
  const account = useAccountPage()
  const accountAddress = user ? readAccountPath(path) : undefined
  // Outside any organization, only the screen that names or joins one, the organizations page and the account pages
  // open; any other address goes to that screen.
  const staysOutside = isFirstOrganizationPath(path) || path === organizationsPath || path === signInPolicyPath || path === menuPagePath || Boolean(accountAddress)
  // Someone in an organization who opens that screen, such as from history, goes on to the start address.
  const firstOrganizationShown = isFirstOrganizationPath(path)
  useEffect(() => {
    if (outsideOrganizations && !staysOutside) navigate(firstOrganizationPath, { replace: true })
    else if (inOrganization && Boolean(current?.organization) && firstOrganizationShown) navigate('/', { replace: true })
  }, [outsideOrganizations, staysOutside, inOrganization, current, firstOrganizationShown, navigate])
  const accountTab = accountAddress && account ? shownPageTab(pageTabs(account.tree), accountAddress.tab) : undefined
  // The account pages are the app's own, under `/-/`; everything else is a page or a resource.
  const menuShown = path === menuPagePath
  const tabs = inOrganization ? bottomBarFromMeta(meta, basePath, place, address?.kind === 'list' || address?.kind === 'page') : []
  // The app never starts on the sidebar's own page, such as kept from before a restart, nor stays on it once More page
  // mode is off, as when the window widens to a desktop's: the first tab opens instead
  const firstTab = tabs.find((tab) => !tab.external)?.href.slice(basePath.length)
  const menuPage = { href: `${basePath}${menuPagePath}`, shown: menuShown }
  const morePage = morePageMode({ desktop: useIsDesktop(), tabs, menuPage }).on
  const started = useRef(false)
  useEffect(() => {
    const starting = !started.current
    started.current = true
    const instead = menuPageInstead(path, firstTab, { starting, morePage })
    if (instead) navigate(instead, { replace: true })
  }, [path, firstTab, morePage, navigate])
  const accountPage = menuShown ? appText('menu') : !user ? undefined : accountAddress ? (account?.title ?? appText('account')) : path === signInPolicyPath ? appText('signInPolicy') : organizationPage
  const resourceLabel = view?.names?.plural ?? (resource && humanize(resource))
  // A full-area record page draws no heading, so the breadcrumb names its record
  const headingless = address?.kind === 'record' && !address.standard && Boolean(meta.views[address.resource]?.record)
  const breadcrumb = accountPage ? [accountPage] : breadcrumbFor({ basePath, address, group: group?.label, page, resourceLabel, headingless, recordTitle: title, recordLoading: titleLoading })
  const singular = view?.names?.singular ?? (resource && humanize(resource))
  // A page with tabs names the tab shown before itself
  const pageTab = page && address?.kind === 'page' ? shownPageTab(pageTabs(page.tree), address.tab) : undefined
  const pageTitle = page ? { title: page.title, ...(pageTab && { tab: pageTab.label }) } : accountAddress && account && { title: account.title, ...(accountTab && { tab: accountTab.label }) }
  useDocumentTitle(documentTitle(titleParts({ address, page: pageTitle, accountPage, resourceLabel, singular, recordTitle: title, recordLoading: titleLoading }), meta.appName))
  const content =
    leaving ? null : accountAddress ? (
      <AccountPage {...accountAddress} />
    ) : user && path === signInPolicyPath ? (
      admin ? <SignInPolicyPage /> : <Notice title={appText('adminsOnly')}>{appText('onlyAdminPolicy')}</Notice>
    ) : organizationPage && path === organizationPath ? (
      <OrganizationPage current={current} basePath={basePath} onChanged={organizations.reload} />
    ) : organizationPage && (path === membersPath || path === invitationsPath) ? (
      !managesOrganization(current) ? <Notice title={appText('ownersOnly')}>{appText('onlyOwners')}</Notice> : path === membersPath ? <MembersPage current={current} statuses={statuses} presence={presence} /> : <InvitationsPage current={current} />
    ) : organizationPage && path === organizationsPath ? (
      <OrganizationsPage state={organizations} basePath={basePath} />
    ) : organizationsPending && organizations.failed ? (
      // The start cache says they are in no organization; only this page load's answer may send them to name one
      <Notice title={organizationText('couldNotReadOrganizations')}>
        <Button className="mt-3" onClick={organizations.reload}>{organizationText('tryAgain')}</Button>
      </Notice>
    ) : outsideOrganizations || organizationsPending ? null : !address ? (
      // The root draws nothing while it opens the start address, rather than a notice it then leaves
      path === '/' ? start.state === 'resolving' || start.address ? null : <Notice title={appText('chooseResource')}>{appText('pickFromSidebar')}</Notice> : <Notice title={appText('notFound')}>{appText('nothingHere')}</Notice>
    ) : address.kind === 'page' ? (
      page ? <ComposedPage key={page.name} name={page.name} {...(address.tab && { tab: address.tab })} {...(address.params && { params: address.params })} /> : <Notice title={appText('notFound')}>{appText.rich('noPage', { page: address.page })}</Notice>
    ) : drawnFrom && drawnFrom.state !== 'ready' ? (
      <SourceNotice status={drawnFrom} />
    ) : (
      // A resource's pages are its content: its source's texts and links for one the app draws from a source
      <InResource resource={address.resource}>
        {address.kind === 'create' ? (
          <CreateRoute key={address.resource} resource={address.resource} values={address.values} />
        ) : address.kind === 'record' ? (
          <RecordPage key={`${address.resource}/${address.key}`} resource={address.resource} recordKey={address.key} />
        ) : (
          <ListPage key={navItemId(address.resource, address.list)} address={address} />
        )}
      </InResource>
    )

  // Staff signed in as the user: their banner shows below the top bar until they stop or the session ends. Below it,
  // the plugins that are off, for an admin.
  const pluginNotice = admin && pluginsOff.length > 0
  // On a read replica, that the data may be outdated while its replication is disconnected or far behind, for everyone.
  const onReplica = meta.replica !== undefined
  const signOutDialog = signingOut && (
    <Dialog
      title={appText('signOutQuestion')}
      description={appText('signOutHelp')}
      onClose={() => setSigningOut(false)}
      actions={
        <>
          <Button onClick={() => setSigningOut(false)}>{appText('signOutCancel')}</Button>
          <Button variant="primary" onClick={() => void confirmSignOut()}>
            {appText('signOutConfirm')}
          </Button>
        </>
      }
    />
  )
  // The screen that names or joins a first organization stands alone, as the sign-in screens before it do
  if (user && outsideOrganizations && isFirstOrganizationPath(path)) {
    return (
      <>
        <FirstOrganizationPage
          path={path}
          basePath={basePath}
          email={user.email}
          mayCreate={organizationSettings?.create === 'everyone' || isAdmin(user)}
          seesAll={(current?.globalRoles.length ?? 0) > 0}
          onSignOut={() => setSigningOut(true)}
        />
        {signOutDialog}
      </>
    )
  }
  return (
    <AppShell
      pageScroll
      sidebarMode={sidebarMode ?? 'text-small'}
      activeItem={place ?? ''}
      breadcrumb={breadcrumb}
      titleStatus={(restored === 'refreshing' || restored === 'failed') && <RefreshMark failed={restored === 'failed'} />}
      staleContent={restored === 'failed' ? 'failed' : undefined}
      user={acting && userToShell(acting)}
      onSignOut={user && (() => setSigningOut(true))}
      signIn={user ? undefined : signIn.link()}
      workspace={current?.organization?.name ?? workspace}
      appName={meta.appName}
      appIcon={meta.appIcon}
      logo={ProjectLogo}
      navGroups={groups}
      bottomBar={tabs}
      menuPage={menuPage}
      bottomBarSearch={bottomBarSearch(meta)}
      userMenu={[inOrganization ? userMenuFromMeta(meta, basePath, place) : [], organizationSettings && user ? organizationMenuItems(basePath, path, organizationText, current) : [], user ? accountMenuItems(basePath, path, admin) : []]}
      account={user && `${basePath}${accountPath}`}
      organizations={
        organizationSettings && {
          label: organizationText('organizations'),
          ...(current?.organization && { current: { id: current.organization.id, name: current.organization.name } }),
          others: organizations.organizations.filter((organization) => organization.id !== current?.organization?.id),
          onSwitch: (id) => void session.organizations.switchTo(id).then(() => reopenIn(basePath)),
        }
      }
      theme={{ preference: theme.preference, onChange: theme.choose }}
      {...(status.menu && { status: status.menu })}
      roles={role.current?.active ? { active: role.current.active, roles: role.current.roles, onSwitch: role.switchTo } : undefined}
      onNavigate={open}
      onBack={back}
      backIsHistory={backIsHistory}
      sidebarNotice={<NewVersionBanner />}
      banner={(staff || pluginNotice || onReplica || shellBanner) && <>{staff && <StaffBanner signIn={staff} onStop={stopStaffSession} />}{pluginNotice && <PluginNotice off={pluginsOff} />}{onReplica && <ReplicaNotice />}{shellBanner}</>}
      search={search.available && inOrganization ? { placeholder: search.placeholder, text: search.text, onTextChange: search.setText, query: search.query, loading: search.loading, groups: search.groups, onSelect: open } : undefined}
      actions={(shellTop || Actions || shellTopEnd || bell || reloadButton || runtimeButton || assistantButton) && <>{shellTop}{Actions && <CustomBoundary name="shell.actions" fallback={null}><Actions /></CustomBoundary>}{shellTopEnd}{bell}{reloadButton}{runtimeButton}{assistantButton}</>}
      overlays={
        <>
          {status.dialog}
          {meta.calls && user && !staff && <CallRings />}
          {signOutDialog}
          {sidebarInvite.dialog}
        </>
      }
      rightPanel={(RightPanel || assistantPanel) && <>{RightPanel && <CustomBoundary name="shell.rightPanel" fallback={null}><RightPanel /></CustomBoundary>}{assistantPanel}</>}
    >
      {/* A page whose code or drawing fails says so in its place, and the next address draws it again */}
      <CustomBoundary name="page" fallback={<Notice title={appText('pageNotLoaded')}>{appText('pageNotLoadedHelp')}</Notice>} resetKey={params.size > 0 ? `${path}?${params}` : path}>
        {content}
      </CustomBoundary>
    </AppShell>
  )
}

const Authenticated = ({ baseUrl, socketOrigin, client, sources, workspace, sidebarMode, ui, assistant, runtime }: Omit<AppProps, 'auth' | 'basePath' | 'initialUrl' | 'pluginLoader' | 'pluginSource' | 'startCache'>) => {
  const { state, session, markSignedOut } = useAuth()
  // A full-width sidebar says the app was updated in a banner, so the toast does not cover the page there
  const sidebarBanner = useSidebarNoticeShown(sidebarMode ?? 'text-small')
  const { path } = useRouter()
  // Someone signed in as themselves keeps their queries between starts; a visitor and staff signed in as someone do not.
  const owner = cacheOwner(state)
  const own = keepsStartCache(state)
  const startCache = useStartCache()
  const persistence = useMemo(() => (startCache && own ? createQueryPersistence({ cache: startCache, owner }) : undefined), [startCache, own, owner])
  // A visitor has no token to ask the session for: their requests go without one, as the anonymous role. Another caller
  // starts with a cache of their own, so a picture or a record fetched for the previous one never shows.
  return (
    <ApiProvider key={owner} baseUrl={baseUrl} socketOrigin={socketOrigin} client={client} sources={sources} token={state.kind === 'visitor' ? undefined : session.token} onUnauthenticated={markSignedOut} persistence={persistence}>
      <MetaGate>
        {/* Cards and other blocks that draw trees of their own find the renderer anywhere in the app */}
        <TreeRendering>
          <ToastProvider>
            {!sidebarBanner && <NewVersionToast />}
            <LiveUpdateCheck />
            {/* The connect page stands alone, without the shell or the plugins that draw in it */}
            {path === connectRoute ? (
              <ConnectRoute />
            ) : (
              <PluginGate ui={ui}>
                <PresenceProvider>
                  <RelayProvider>
                    <RecordTitles>
                      <ShellFrames>
                        <StepUpPrompt>
                          <Routes workspace={workspace} sidebarMode={sidebarMode} assistant={assistant} runtime={runtime} />
                        </StepUpPrompt>
                      </ShellFrames>
                    </RecordTitles>
                  </RelayProvider>
                </PresenceProvider>
              </PluginGate>
            )}
          </ToastProvider>
        </TreeRendering>
      </MetaGate>
    </ApiProvider>
  )
}

// A public form needs no session: anyone opens it, signed in or not, and it sends without a token.
const PublicFormGate = ({ baseUrl, client, ui, children }: Pick<AppProps, 'baseUrl' | 'client' | 'ui'> & { children: ReactNode }) => {
  const address = useFormAddress()
  if (!address) return children
  return (
    <ApiProvider baseUrl={baseUrl} client={client}>
      <ProjectUiContext.Provider value={ui ?? {}}>
        <PublicFormPage key={address.name} name={address.name} />
      </ProjectUiContext.Provider>
    </ApiProvider>
  )
}

// A guest link opens the guest's page, for someone with no account, and nothing else of the app.
const GuestCallGate = ({ baseUrl, socketOrigin, children }: { baseUrl?: string; socketOrigin?: string; children: ReactNode }) => {
  const address = useGuestCallAddress()
  const { basePath } = useRouter()
  if (!address) return children
  const api = new URL(baseUrl ?? '/api/v1', window.location.href)
  const systemPath = `${api.origin}${api.pathname.slice(0, api.pathname.lastIndexOf('/'))}`
  return <GuestCallPage link={address.token} systemPath={systemPath} base={`${window.location.origin}${basePath}`} {...(socketOrigin && { socketOrigin })} />
}

/**
 * The admin: a public form at `/-/forms/<name>` for anyone, a guest link's call at `/-/call-guest` for its guest, the sign-in route first, `/-/sign-in`, or browsing as a
 * visitor when the project's anonymous role reads, then a sidebar from `/meta`, `/:page` composed pages, `/:resource`
 * lists and `/:resource/:key` records. Fills its parent, in the theme this browser chose, light, dark or the system's.
 */
export const App = ({ auth, workspace, basePath, initialUrl, pluginLoader, pluginSource, locale, nativeBridge, startCache, ...rest }: AppProps) => {
  // Before `/meta` names the app's language, and when it names none, the screens are in this one
  setFallbackLocale(locale ?? 'en')
  const apiOrigin = rest.baseUrl && new URL(rest.baseUrl, window.location.href).origin
  const updater = useMemo(() => appLiveUpdater(nativeBridge), [nativeBridge])
  const afterSignIn = useMemo(() => updater && (() => updateAfterSignIn(updater, sessionPageKeeper())), [updater])
  const tabBar = useMemo(() => nativeTabBar(nativeBridge), [nativeBridge])
  const edgeSwipe = useMemo(() => nativeEdgeSwipe(nativeBridge), [nativeBridge])
  // The splash, and index.html's start screen below it, cover the app from launch, or from a reload into a release, until
  // it draws past its loading screens: the auth check, `/meta` and the plugins, so the first thing seen is the page, from
  // the start cache when it has one
  const splash = useMemo(
    () =>
      createSplashHold(() => {
        removeStartScreen(document)
        void nativeSplash(nativeBridge)?.hide()
        tellUiReady()
      }),
    [nativeBridge],
  )
  useEffect(() => splash.start(), [splash])
  // The pages' code loads while the start waits for the sign-in check, whose request the effects below have sent
  useEffect(() => void preloadPages(), [])
  return (
    <SplashHoldProvider value={splash}>
      <StartCacheProvider value={startCache}>
        <ThemeProvider>
          <NativeTabBarContext.Provider value={tabBar}>
          <NativeEdgeSwipeContext.Provider value={edgeSwipe}>
          <LiveUpdateProvider updater={updater}>
            <AuthProvider session={auth} {...(apiOrigin && { origin: apiOrigin })} {...(nativeBridge && { nativeBridge })} {...(afterSignIn && { afterSignIn })}>
              <Router basePath={basePath} initialUrl={initialUrl}>
                <ConnectPopupReturn>
                <LiveUpdateResume />
                {nativeBridge && apiOrigin && <NativePushTap nativeBridge={nativeBridge} apiOrigin={apiOrigin} />}
                <PluginSourceProvider {...(pluginLoader && { loader: pluginLoader })} {...(pluginSource && { source: pluginSource })}>
                  <AuthLocale>
                    <PublicFormGate baseUrl={rest.baseUrl} client={rest.client} ui={rest.ui}>
                      <GuestCallGate {...(rest.baseUrl && { baseUrl: rest.baseUrl })} {...(rest.socketOrigin && { socketOrigin: rest.socketOrigin })}>
                        <SignedOutApiProvider value={{ ...(rest.baseUrl && { baseUrl: rest.baseUrl }), ...(rest.client && { client: rest.client }) }}>
                        <AuthGate workspace={workspace}>
                          <Authenticated workspace={workspace} {...rest} />
                        </AuthGate>
                        </SignedOutApiProvider>
                      </GuestCallGate>
                    </PublicFormGate>
                  </AuthLocale>
                </PluginSourceProvider>
                </ConnectPopupReturn>
              </Router>
            </AuthProvider>
          </LiveUpdateProvider>
          </NativeEdgeSwipeContext.Provider>
          </NativeTabBarContext.Provider>
        </ThemeProvider>
      </StartCacheProvider>
    </SplashHoldProvider>
  )
}

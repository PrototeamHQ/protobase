import path from 'node:path'
import { nativeFingerprint } from '@protobase/server/mobile-release'
import type { Extension } from '../project/extensions'
import { withoutAndroidSigning } from './android-signing'
import { apiUrl, checkReleaseUrl, httpAllowances } from './api-origin'
import { capRunArgs } from './cap-run-args'
import type { CaptureChild } from './capture-child'
import { capacitorRunner } from './capacitor'
import { capacitorConfig, writeCapacitorConfig } from './capacitor-config'
import { childEnv, envFileKeys, projectEnvFiles } from './child-env'
import { runChild, type RunChild } from './child-process'
import { deviceAppName } from './device-app-name'
import { protobaseVersion } from '../version/version'
import { appIcon } from './app-icon'
import { generatePlatform } from './generate'
import { hasGoogleServices, missingGoogleServices } from './google-services'
import { iconBackground } from './icon-background'
import type { ApnsEnvironment } from './ios-push'
import { liveUpdateSettings } from './live-update-settings'
import { loadMobileProject } from './load-project'
import { checkMobileConfig } from './mobile-config'
import { signForDevelopment } from './development-signing'
import { checkInstalledPlugins, checkPinnedNative, pinnedNative } from './pinned-packages'
import type { Platform } from './platform'
import { checkIosPlugins, checkProtobasePlugin, guardIosLiveUpdate, guardLiveUpdate } from './protobase-plugin'
import { splashBackgrounds } from './splash-backgrounds'
import { splashColors } from './splash-colors'
import { splashImage } from './splash-image'
import { buildWebPart, placeholderWebPart, type WebPartInput } from './web-part'
import { mobileSpec, prepareWorkspace, workspaceDir, workspacePackageJson } from './workspace'

export type MobileInput = {
  /** The project folder, the one the command runs in. */
  projectDir: string
  platform: Platform
  /** The server the app calls; default the app's URL. */
  api?: string
  extensions: Extension[]
  /** For `run`: the device or simulator. */
  target?: string
  /** For `run` on iOS: the Apple Developer team that signs the app for development, to run it on a device. */
  team?: string
  /** For `dev`: the port of the `protobase dev` this process runs, which the app opens instead of its own files. */
  live?: number
  /**
   * The environment for npm, Capacitor, Gradle and Xcode, when it was taken before something else wrote into this
   * process's, as `protobase dev` does; default taken as the command starts, from `mobileChildEnv`.
   */
  env?: Record<string, string>
  /** For `build`: a store release, which calls its server over https only. */
  release?: boolean
}

/** What a mobile command runs, which tests replace. */
export type MobileDeps = { run?: RunChild; capture?: CaptureChild; build?: WebPartInput['build']; fetch?: typeof fetch }

/**
 * The environment for npm, Capacitor, Gradle and Xcode: this process's as it is now, without the keys of the env files
 * Bun loaded from the project's folder before the CLI started, nor the Android upload key's. Taken before the project's
 * .env and config are loaded, or protobase dev starts, which all write into the environment.
 */
export const mobileChildEnv = (projectDir: string) => withoutAndroidSigning(childEnv({ ...process.env }, envFileKeys(projectEnvFiles(projectDir))))

// Generates the platform's native project from the project's config, and gives what runs Capacitor in it.
export const prepare = async ({ projectDir, platform, api, extensions, live, release, env: takenEnv }: MobileInput, { run = runChild, build, fetch }: MobileDeps) => {
  const env = takenEnv ?? mobileChildEnv(projectDir)
  if (live !== undefined && api !== undefined) throw new Error('A live run opens protobase dev, which serves the API itself: it takes no --api')
  const project = await loadMobileProject(projectDir, extensions)
  const mobile = checkMobileConfig(project.mobile)
  // Read before anything is installed, so a theme the splash screen cannot take stops at once.
  const theme = await splashColors(projectDir)
  const splash = splashBackgrounds(mobile.splash, theme)
  const ownIcon = mobile.icon === undefined ? undefined : { file: mobile.icon, background: iconBackground(project.backgroundColor, theme) }
  const url = live === undefined ? apiUrl(api, project.auth?.issuer, platform) : new URL(`http://localhost:${live}`)
  if (release) checkReleaseUrl(url)
  const allowances = httpAllowances(url)
  const onWarning = (message: string) => void process.stderr.write(`warning: ${message}\n`)
  // Asked before anything is installed, so a release its server names no app stops at once.
  const appName = await deviceAppName({ url, auth: project.auth, env: process.env, ...(release && { release }), ...(fetch && { fetch }), onWarning })

  const ws = workspaceDir(projectDir)
  const plugins = Object.keys(mobile.plugins ?? {})
  await prepareWorkspace(ws, workspacePackageJson({ mobileSpec: mobileSpec(), ...(mobile.plugins && { plugins: mobile.plugins }) }), (command, args) => run(command, args, { cwd: ws, env }))
  checkInstalledPlugins(ws, plugins)
  checkPinnedNative(ws)
  // Drawn before the app's files are built, so an icon or splash image the platforms cannot take stops early.
  const icon = ownIcon && (await appIcon({ ws, projectDir, platform, ...ownIcon }))
  const ownSplash = await splashImage({ ws, projectDir, splash: mobile.splash, platform })

  const { builtInOrder } = live === undefined ? await buildWebPart({ projectDir, ws, extensions, apiOrigin: url.origin, ...(build && { build }), onWarning }) : await placeholderWebPart(ws)
  const fingerprint = nativeFingerprint(pinnedNative, mobile.plugins, { push: project.notifications })
  // Native push comes with notifications(); on Android only with the project's Firebase file, without which it crashes.
  const push = project.notifications && (platform === 'ios' || (await hasGoogleServices(projectDir)))
  if (project.notifications && !push) onWarning(missingGoogleServices(projectDir))
  const liveUpdate = liveUpdateSettings({ ...(mobile.publicKey && { publicKey: mobile.publicKey }), ...(builtInOrder && { builtInOrder }), apiOrigin: url.origin, live: live !== undefined })
  if (liveUpdate.note) process.stderr.write(`note: ${liveUpdate.note}\n`)
  // An iOS store release registers with production APNs, every other iOS build with the sandbox.
  const apnsEnvironment: ApnsEnvironment | undefined = push && platform === 'ios' ? (release ? 'production' : 'sandbox') : undefined
  const config = { appId: mobile.appId, appName, fingerprint, shellVersion: protobaseVersion, plugins, allowances, apiOrigin: url.origin, platform, ...(release && { release }), ...(push && { push }), ...(apnsEnvironment && { apnsEnvironment }) }
  await writeCapacitorConfig(ws, capacitorConfig({ ...config, ...(liveUpdate.settings && { liveUpdate: liveUpdate.settings }) }))
  const cap = capacitorRunner(ws, env, run)
  await generatePlatform(ws, platform, { ...allowances, splash, ...(ownSplash && { splashImage: ownSplash }), ...(icon && { icon }), ...(push && platform === 'android' && { googleServicesFrom: projectDir }), ...(apnsEnvironment && { apnsEnvironment }) }, cap)
  if (platform === 'android') {
    await guardLiveUpdate(ws)
    await checkProtobasePlugin(ws)
  } else {
    await guardIosLiveUpdate(ws)
    await checkIosPlugins(ws)
  }
  return { ws, url, fingerprint, cap, env, appId: mobile.appId }
}

export const summary = (projectDir: string, { ws, url, fingerprint }: { ws: string; url: URL; fingerprint: string }) =>
  `workspace ${path.relative(projectDir, ws)}, api ${url.origin}, native fingerprint ${fingerprint}\n`

/** `protobase ios run` and `android run`: generates the native project and runs the app on a simulator, emulator or device. */
export const mobileRun = async (input: MobileInput, out: (text: string) => void, deps: MobileDeps = {}) => {
  const prepared = await prepare(input, deps)
  out(summary(input.projectDir, prepared))
  const target = input.team ? await signForDevelopment({ ws: prepared.ws, env: prepared.env, team: input.team, ...(input.target && { target: input.target }) }, deps) : input.target
  await prepared.cap(capRunArgs({ platform: input.platform, url: prepared.url, ...(target && { target }), ...(input.live !== undefined && { live: input.live }) }))
}

/** `protobase ios open` and `android open`: generates the native project and opens it in Xcode or Android Studio. */
export const mobileOpen = async (input: Omit<MobileInput, 'target' | 'live' | 'team' | 'env'>, out: (text: string) => void, deps: MobileDeps = {}) => {
  const prepared = await prepare(input, deps)
  out(summary(input.projectDir, prepared))
  await prepared.cap(['open', input.platform])
}

import { moduleStepSources, requireFinishedModuleForgets, requireRecordedModuleSteps } from '../modules/migrations'
import type { KeyObject } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { bundleLayout, bundleMigrations, bundleNodeModules, manifestFile, type BundleManifest } from '../bundle/manifest'
import { bundleChanges } from './bundle-changes'
import { checkedBundleMigrations } from './bundle-migrations'
import { configCodeHash } from './config-hash'
import { buildConfigBundle, buildSourceConfig } from './config-bundle'
import { bundleMobile } from './bundle-mobile'
import { bundleProtobaseVersion } from '../version/project-version'
import { copyPackages } from './packages/copy-packages'
import { shellForBuild, shellManifestFile } from './shell'
import { buildTheme } from './theme'
import { buildIcons } from './app-icons'
import { checkPageScopes } from './page-scope-check'
import { checkViews, checkProjectViews, extensionTrees } from './view-check'
import { moduleFolder } from '../modules/source'
import type { Extension } from '../project/extensions'
import { protobaseFolder } from '../project/protobase-folder'
import { pinnedNative } from '../mobile/pinned-packages'
import { writeBundleRelease } from './bundle-release'
import { buildFrames } from '../frames/build-frames'

export type DeployBundleInput = {
  projectDir: string
  outDir: string
  bun?: boolean
  extensions?: Extension[]
  /** Writes each script of the shell with a `//# debugId=` comment and its source map beside it. */
  sourceMaps?: boolean
  /** Hears what the build does not fail on but the developer should know, such as a token the theme misspells. */
  onWarning?: (message: string) => void
  /** Fails the build on what it otherwise warns of in the pages: a bare name a nearer record shadows. */
  strict?: boolean
  /** The app's own mobile signing key (`PROTOBASE_MOBILE_SIGNING_KEY`): with a mobile section, it signs the app's release.json. */
  signingKey?: KeyObject
}

// A folder of the output that a build writes, such as node_modules, is replaced only when the previous build's
// manifest names it as its own under `key`, so a build into the project folder itself never deletes the project's.
const ownsFolder = async (outDir: string, name: string, key: 'nodeModules' | 'migrations') => {
  const dir = path.join(outDir, name)
  if (!existsSync(dir)) return false
  const manifest = path.join(outDir, manifestFile)
  const previous = existsSync(manifest) ? (JSON.parse(await readFile(manifest, 'utf8')) as Record<string, unknown>) : undefined
  if (previous?.[key] !== name) throw new Error(`${dir} was not written by \`protobase build\`; build into another folder (--out)`)
  return true
}

// The shell's files, without the file naming its version, which the manifest carries instead, and its source maps
// beside its scripts when asked for.
const copyShell = async (publicDir: string, sourceMaps: boolean) => {
  const { dir, sourceMapsDir, shell, scratch } = await shellForBuild(sourceMaps)
  try {
    await rm(publicDir, { recursive: true, force: true })
    await cp(dir, publicDir, { recursive: true, filter: (file) => path.basename(file) !== shellManifestFile })
    if (sourceMapsDir) await cp(sourceMapsDir, publicDir, { recursive: true })
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true })
  }
  return shell
}

// The folder a host deploys: the config module for the serve runtime with the packages it loads from disk; under
// public/ the prebuilt app (the shell), its
// theme, checked and minified, and its icons; the project's db/migrations as migrations/; and the manifest saying which
// paths go to the server, which Protobase version the bundle runs on, its theme, shell and migrations,
// which icons are the project's own, the native packages the shell runs on in the mobile app, and with a mobile section
// its app id, native plugins and whether it has native push, with a signing key the app's release.json beside the public files (writeBundleRelease), and for an app that uses or can move to Realtime the app's part of its entry in the Protobase Realtime apps file, as `realtime`, and the change model a reader of the WAL maps rows to resources by, as `changes`, and the SHA-256 of the config module, which holds every access rule, as `access`. Of the project's server config only the config folder runs at build time, to check its views against its resources.
export const buildDeployBundle = async ({ projectDir, outDir, bun, extensions = [], sourceMaps = false, onWarning, strict = false, signingKey }: DeployBundleInput): Promise<BundleManifest> => {
  const config = await buildSourceConfig(projectDir, extensions)
  const moduleSteps = await moduleStepSources(config.appModules)
  const moduleDirs = (config.appModules ?? []).map(moduleFolder)
  const protobase = bundleProtobaseVersion(projectDir)
  const ownPackages = await ownsFolder(outDir, bundleNodeModules, 'nodeModules')
  const replace = await ownsFolder(outDir, bundleMigrations, 'migrations')
  const migrations = await checkedBundleMigrations({ projectDir, outDir, replace }, async (dir) => {
    await requireFinishedModuleForgets(dir, dir)
    if (config.appModules?.length) await requireRecordedModuleSteps(dir, config.appModules, moduleSteps)
  })
  if (ownPackages) await rm(path.join(outDir, bundleNodeModules), { recursive: true, force: true })
  const { native, mobile, notifications, realtime } = await buildConfigBundle({ projectDir, outFile: path.join(outDir, bundleLayout.server), bun, extensions }, config, moduleSteps)
  const access = await configCodeHash(path.join(outDir, bundleLayout.server))
  const mobileSection = bundleMobile(mobile, notifications)
  const { pages, views, models, dialogs, shell: shellTrees } = await (moduleDirs.length ? checkProjectViews(config) : checkViews(projectDir))
  const realtimePart = await realtime({ views, models })
  checkPageScopes(pages, models, { strict, onWarning, views })
  const packages = native.length > 0 ? await copyPackages(native, path.join(outDir, bundleNodeModules)) : []
  const publicDir = path.join(outDir, bundleLayout.public)
  const shell = await copyShell(publicDir, sourceMaps)
  for (const warning of await buildTheme({ projectDir, outFile: path.join(publicDir, bundleLayout.theme) })) onWarning?.(warning)
  const icons = await buildIcons({ projectDir, publicDir })
  // Every frame the config uses, a dialog's and the shell's too, as the server counts them
  const extended = await Promise.all(extensions.map((extension) => extensionTrees(extension.dir, projectDir)))
  const frames = await buildFrames({ projectDir, publicDir, used: { pages, views, dialogs, shell: shellTrees, extended }, ignore: [outDir, path.join(projectDir, protobaseFolder), ...moduleDirs], extensions: [...extensions.map((extension) => extension.dir), ...moduleDirs] })
  const builtAt = Date.now()
  if (mobileSection?.appId && signingKey) await writeBundleRelease({ publicDir, spa: bundleLayout.spa, appId: mobileSection.appId, mobile: mobileSection, native: pinnedNative, builtAt, signingKey })
  const manifest: BundleManifest = {
    version: 3,
    protobase,
    builtAt,
    ...bundleLayout,
    api: [...bundleLayout.api],
    shell,
    icons,
    native: pinnedNative,
    ...(mobileSection && { mobile: mobileSection }),
    ...(packages.length > 0 ? { nodeModules: bundleNodeModules } : {}),
    ...(migrations ? { migrations } : {}),
    ...(realtimePart && { realtime: realtimePart }),
    changes: bundleChanges(models),
    access,
    ...(Object.keys(frames).length > 0 && { frames }),
  }
  await writeFile(path.join(outDir, manifestFile), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

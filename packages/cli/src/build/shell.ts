import { rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { build } from 'vite'
import type { BundleShell } from '../bundle/manifest'
import { adminAppDir, uiPackageDir } from '../project/admin-app'
import { faviconLink } from '../project/favicon-link'
import { themeLink } from '../project/theme-link'
import { serviceWorker } from '../project/service-worker'
import { serviceWorkerFile } from './service-worker-code'
import { readPackageJson } from './packages/package-dir'
import { moveSourceMaps } from './source-maps'
import { shellCodeSplitting } from './shell-chunks'
import { pinnedNative } from '../mobile/pinned-packages'
import { firstPartyCode } from './first-party-code'
import { shellManifestFile, type ShellManifest } from './installed-shell'

/** The shell's files, as URL paths: its page, its content-hashed assets and its service worker. */
export const shellPaths = ['/index.html', '/assets', `/${serviceWorkerFile}`]

// The Protobase version of the @protobase/ui the CLI builds the shell from, built now.
const shellIdentity = async (): Promise<BundleShell> => {
  const ui = await readPackageJson(uiPackageDir)
  if (!ui.version) throw new Error(`${uiPackageDir} names no version`)
  return { protobase: ui.version, paths: shellPaths, builtAt: Date.now() }
}

/**
 * The admin app as a production build, the same for every project: index.html and content-hashed files under assets/,
 * with protobase.shell.json saying which version it is and the native packages it runs on. Asset URLs are absolute, so index.html works as the answer to
 * any deep link. It calls /api on its own origin, draws the project from what `/meta` serves, and links the project's theme at /protobase.theme.css and its favicon at /protobase.favicon.svg, and registers its service worker. With `sourceMapsDir`, each script ends with a `//# debugId=` comment
 * and names no map, and its source map, carrying the same debug id, goes to the same place under `sourceMapsDir`. The
 * start loads react, vendor and app chunks and the pages load lazily (./shell-chunks), so an update mostly downloads only the app's code.
 */
export const buildShell = async (outDir: string, sourceMapsDir?: string) => {
  const sourceMaps = sourceMapsDir !== undefined
  // Vite builds for a NODE_ENV that is already set (vitest sets `test`, a .env may set `development`), and React then
  // ships its development build; the shell is always a production build.
  const nodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  await build({
    configFile: false,
    root: adminAppDir,
    base: '/',
    mode: 'production',
    publicDir: false,
    logLevel: 'warn',
    plugins: [themeLink(), faviconLink(), serviceWorker(), react(), tailwindcss(), firstPartyCode()],
    // Web workers are builds of their own, which take the source maps from `build` but not the output's debug ids.
    worker: { rolldownOptions: { output: { sourcemapDebugIds: sourceMaps } } },
    build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 4096, sourcemap: sourceMaps && 'hidden', rolldownOptions: { output: { sourcemapDebugIds: sourceMaps, codeSplitting: shellCodeSplitting } } },
  }).finally(() => {
    if (nodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnv
  })
  if (sourceMapsDir !== undefined) {
    await rm(sourceMapsDir, { recursive: true, force: true })
    await moveSourceMaps(outDir, sourceMapsDir)
  }
  const shell = await shellIdentity()
  const manifest: ShellManifest = { ...shell, native: pinnedNative }
  await writeFile(path.join(outDir, shellManifestFile), `${JSON.stringify(manifest, null, 2)}\n`)
  return shell
}

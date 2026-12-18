import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { appPageProblem } from '@protobase/server/mobile-release'
import { bundleLayout, readManifest } from '../bundle/manifest'
import { buildDeployBundle, type DeployBundleInput } from '../build/deploy-bundle'
import type { Extension } from '../project/extensions'

/** The workspace folder Capacitor copies into the app (its `webDir`): only the files a bundle serves from `public/`. */
export const webPartDir = 'web'

export type WebPartInput = {
  projectDir: string
  /** The mobile workspace. */
  ws: string
  extensions: Extension[]
  build?: (input: DeployBundleInput) => Promise<unknown>
  onWarning?: (message: string) => void
}

/**
 * The app's files: the deploy bundle's `public/` (the shell, the project's UI plugins, theme and favicon) as built. Its
 * index.html names no API origin: the app's native side adds it as the page loads, from the app's settings, to the
 * built-in files and to every release alike. The bundle is built beside it and removed, so its server config module
 * and packages never sit where Capacitor copies from. Gives the files' release order, the bundle's build time, as
 * `protobase build` writes it into the release.json of the same files, `undefined` when the bundle names none: the
 * live updater takes only a release above it.
 */
export const buildWebPart = async ({ projectDir, ws, extensions, build = buildDeployBundle, onWarning }: WebPartInput) => {
  const bundle = path.join(ws, 'bundle')
  const web = path.join(ws, webPartDir)
  await rm(bundle, { recursive: true, force: true })
  await build({ projectDir, outDir: bundle, extensions, ...(onWarning && { onWarning }) })
  const { builtAt } = await readManifest(bundle)
  await rm(web, { recursive: true, force: true })
  await cp(path.join(bundle, bundleLayout.public), web, { recursive: true })
  await rm(bundle, { recursive: true, force: true })
  const problem = appPageProblem(await readFile(path.join(web, bundleLayout.spa)))
  if (problem) throw new Error(`The app cannot name its API origin: ${problem}`)
  return { builtInOrder: builtAt }
}

/** A stand-in for the app's files in a live run (`ios dev`, `android dev`), where the app opens `protobase dev` and never shows them. */
export const placeholderWebPart = async (ws: string) => {
  const web = path.join(ws, webPartDir)
  await rm(web, { recursive: true, force: true })
  await mkdir(web, { recursive: true })
  await writeFile(path.join(web, bundleLayout.spa), '<!doctype html><title>protobase dev</title>\n')
  return { builtInOrder: undefined }
}

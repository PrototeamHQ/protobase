import path from 'node:path'
import { readManifest } from '../bundle/manifest'
import { appFilesIn } from '../project/app-files'
import { projectErrorReporter } from '../project/error-reporter'
import type { ServedSite } from './app'
import { bundleUi } from './bundle-ui'
import { checkBundleManifest } from './bundle-manifest'
import { reportCrashes } from './crash-reports'
import { readServeEnv } from './env'
import { startServe } from './lifecycle'
import { loadBundle } from './load-bundle'
import { closeOnSignals } from './signals'

// Loads the config module of a bundle from `protobase build`, which has its manifest beside it, and serves it until
// SIGTERM or SIGINT; `/meta` names the icons and frames the manifest lists. With a DSN set, its 500s and crashes go to the error tracker, those thrown in the bundle's own code as the app's.
export const serveBundle = async (file: string, env: Record<string, string | undefined>, out: (text: string) => void, site?: ServedSite) => {
  const serveEnv = readServeEnv(env)
  checkBundleManifest(file)
  const manifest = await readManifest(path.dirname(file))
  // The config is read again here, with this environment.
  const config = await loadBundle(file)
  const reporter = await projectErrorReporter(config, env, appFilesIn(file))
  if (reporter) reportCrashes(reporter)
  const server = await startServe({ config, env: serveEnv, site, ui: bundleUi(manifest), ...(manifest.builtAt !== undefined && { builtAt: manifest.builtAt }), ...(reporter && { reporter }) })
  closeOnSignals(server.close)
  out(`protobase serve listening on port ${server.port}\n`)
  return server
}

import path from 'node:path'
import { readManifest } from '../bundle/manifest'
import { installedShellDir } from '../build/shell'
import { bundleSite } from './bundle-site'
import { hostInternalClient } from './host-internal-client'
import { ownShellDir, servedShell } from './served-shell'
import { serveBundle } from './serve-bundle'

// A bundle folder from `protobase build`, served as a host serves it: the manifest's api paths by the server, the
// rest from its public folder with the SPA fallback; the shell's paths from this server's own shell when it
// has one (`PROTOBASE_SHELL`, else the installed @protobase/ui's), but for an app with a mobile section (ownShellDir).
// That shell's page names the hosting platform's client code when the server's own environment names it, read before
// the bundle's code runs; `loaded` says where the env files are that may not name it.
export const serveBundleDir = async (dir: string, env: Record<string, string | undefined>, out: (text: string) => void, loaded: { cwd: string; envFile?: string }) => {
  const internalClient = hostInternalClient(env, loaded)
  const manifest = await readManifest(dir)
  const { shell, note } = await servedShell(ownShellDir(manifest.mobile, env, installedShellDir))
  const bundled = bundleSite(dir, manifest)
  const site = shell ? { ...bundled, shell, ...(internalClient && { internalClient }) } : bundled
  const server = await serveBundle(path.join(dir, manifest.server), env, out, site)
  out(`  app      ${note}\n`)
  return server
}

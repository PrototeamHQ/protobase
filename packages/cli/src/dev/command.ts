import path from 'node:path'
import type { Command } from 'commander'
import type { ViteDevServer } from 'vite'
import { parsePort } from '../mobile/arguments'
import type { Platform } from '../mobile/platform'
import { moduleFolder } from '../modules/source'
import { placeholderSecretWarning } from '../project/placeholder-secret'
import { parseHosts } from './hosts'
import type { DevOptions } from './run'

const out = (text: string) => process.stdout.write(text)

const warn = (message: string | undefined) => message && process.stderr.write(`warning: ${message}\n`)

const collect = (value: string, previous: string[]) => [...previous, value]

/** Adds the options of `protobase dev`'s server to `command`: `dev` takes them, and so do `ios dev` and `android dev`. */
export const devServerOptions = (command: Command) =>
  command
    .option('--json', 'report command errors as JSON')
    .option('--port <port>', "port for the app and API, kept as the project's port (default: the kept one, else a free random one)", parsePort)
    .option('--env <variable>', 'environment variable holding the database URL', 'DATABASE_URL')
    .option('--allowed-hosts <hosts>', 'extra Host headers to accept, comma separated; a leading dot matches subdomains (.trycloudflare.com)')
    .option('--cache-dir <dir>', "Vite's dependency cache, so parallel dev servers do not share one")
    .option('--extend <dir>', "merge the protobase.config.ts in this folder before the project's, repeatable", collect, [])
    .option('--no-jobs', "run none of the app's jobs and deliver none of its events, such as against its hosted database")
    .option('--api <url>', 'serve the admin app alone, with the API of the running Protobase instance at this URL; no database or API process')

/** What `devServerOptions` parses. */
export type DevServerOpts = { port?: number; env: string; allowedHosts?: string; cacheDir?: string; extend: string[]; jobs: boolean; api?: string }

/** The app a dev command also runs live, on a simulator, an emulator or an Android device. */
export type DevDevice = { platform: Platform; target?: string }

type SharedDevOptions = Omit<DevOptions, 'envVar' | 'jobs' | 'onApiExit'>

const runUiDevAgainst = async (api: string, options: SharedDevOptions) => {
  const [{ runUiDev }, { remoteApiOrigin }] = await Promise.all([import('./run-ui'), import('./remote-api')])
  return runUiDev({ ...options, api: remoteApiOrigin(api) }, out)
}

const runFullDev = async (options: DevOptions) => {
  const [{ runDev }, { urlPortWarning }] = await Promise.all([import('./run'), import('./url-port')])
  const server = await runDev(options, out)
  warn(placeholderSecretWarning(process.env))
  warn(urlPortWarning(process.env, options.port))
  return server
}

const listeningPort = (server: ViteDevServer) => {
  const address = server.httpServer?.address()
  if (typeof address === 'object' && address) return address.port
  throw new Error('protobase dev is not listening on a port')
}

// The dev server may hold the process open once closed, so the command exits once the central error handler has set
// the exit code of a failure.
const exitWhenSettled = () => void setImmediate(() => process.exit())

/** `protobase dev`, and with a device `ios dev`, `android dev`, `dev --ios` and `dev --android`. */
export const runDevCommand = async (opts: DevServerOpts, device?: DevDevice) => {
  const [{ resolveExtensions }, { writeProjectTypes }, { devPort, readSavedPort }, { checkPortFree }] = await Promise.all([import('../project/extensions'), import('../project/project-types'), import('./dev-port'), import('./loopback')])
  // An extension is config the API merges; against another API, which loads none, it would do nothing on the web. A
  // native app still takes its mobile section, notifications and sign-in from it
  if (opts.api && opts.extend.length > 0 && !device) throw new Error('--extend merges an extension\'s protobase.config.ts into the API, and dev --api runs no API; leave out one of them')
  const projectDir = process.cwd()
  const extensions = resolveExtensions(opts.extend)
  // Before the app's modules load, which takes seconds: a second dev in the same project ends at once.
  const wanted = opts.port ?? await readSavedPort(projectDir)
  if (wanted) await checkPortFree(wanted)
  const full = opts.api ? undefined : await import('../modules/preflight')
  const config = await full?.loadModulesForCommand(projectDir, 'dev', extensions)
  await writeProjectTypes(projectDir, config?.appModules)
  const shared = {
    extensions,
    ...(full && { moduleDirs: async () => (await full.loadModulesForCommand(projectDir, 'dev', extensions, { fresh: true })).appModules?.map(moduleFolder) ?? [] }),
    port: await devPort(projectDir, opts.port),
    projectDir,
    cacheDir: opts.cacheDir && path.resolve(opts.cacheDir),
    allowedHosts: parseHosts(opts.allowedHosts),
  }
  const start = (onApiExit?: (code: number) => void) =>
    opts.api ? runUiDevAgainst(opts.api, shared) : runFullDev({ ...shared, envVar: opts.env, jobs: opts.jobs, ...(onApiExit && { onApiExit }) })

  if (!device) {
    const server = await start()
    process.once('SIGINT', () => void server.close().then(() => process.exit(0)))
    process.once('SIGTERM', () => void server.close().then(() => process.exit(0)))
    return
  }

  const { mobileDev } = await import('../mobile/live-dev')
  const startDev = async (onApiExit: (code: number) => void) => {
    const server = await start(onApiExit)
    return { port: listeningPort(server), close: () => server.close() }
  }
  const input = { projectDir, platform: device.platform, extensions, ...(device.target && { target: device.target }) }
  process.exitCode = await mobileDev(input, startDev, out).finally(exitWhenSettled)
}

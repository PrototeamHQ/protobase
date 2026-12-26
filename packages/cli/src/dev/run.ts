import type { Server as HttpServer } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import { adminAppDir } from '../project/admin-app'
import { requireAppFiles } from './app-files'
import type { Extension } from '../project/extensions'
import { checkDatabase } from './check-database'
import { devDatabase } from './dev-database'
import { devAddress } from './dev-port'
import { alsoOnIpv6, checkPortFree } from './loopback'
import { authDriftLines } from './auth-drift-lines'
import { loginLine } from './login-line'
import { loadNearestEnvFile } from './env'
import { apiForward } from './api-forward'
import { forkApiChild, type ApiChild } from './api-child'
import { devRelayPortVariable } from './relay-forward'
import { freePort } from './relay-process'

export type DevOptions = {
  port: number
  envVar: string
  projectDir: string
  // Overrides the admin app of @protobase/ui; used by tests.
  appDir?: string
  // Vite's dependency cache; defaults to node_modules/.vite, which concurrent dev servers share.
  cacheDir?: string
  allowedHosts: string[]
  // Merged before the project's configs, as `protobase build --extend` merges them.
  extensions?: Extension[]
  // Selected module sources, where dev serves their frames.
  moduleDirs?: () => Promise<string[]>
  // False runs none of the app's jobs and delivers none of its events, so a hosted app on the same database is the only one that does.
  jobs?: boolean
  // What dev does when its API process ends while serving; default closes the server and exits with the process's code.
  onApiExit?: (code: number) => void
}

export const runDev = async (options: DevOptions, out: (text: string) => void) => {
  loadNearestEnvFile(options.projectDir)
  const appDir = options.appDir ?? adminAppDir
  requireAppFiles(appDir)
  const database = await devDatabase(options.envVar, options.projectDir, out)
  const { url } = database
  // Dev stops the server as it closes, after the API; this also stops it when dev ends otherwise, such as on a crash.
  process.once('exit', database.stop)
  const stopDatabaseAndThrow = (error: Error): never => {
    database.stop()
    throw error
  }
  await checkDatabase(url, options.projectDir).catch(stopDatabaseAndThrow)
  if (options.port !== 0) await checkPortFree(options.port).catch(stopDatabaseAndThrow)

  const extensions = options.extensions ?? []
  process.env.PROTOBASE_PROJECT = options.projectDir
  process.env.PROTOBASE_EXTENSIONS = JSON.stringify(extensions)
  process.env.PROTOBASE_DATABASE_URL = url
  // The app's own code, such as its functions, reads the project's own PostgreSQL as DATABASE_URL too.
  if (database.line) process.env.DATABASE_URL = url
  process.env.PROTOBASE_DEV_JOBS = String(options.jobs ?? true)
  // The relay protobase dev runs for an app with realtime.relay listens here (dev-relay.ts), whatever reload started it.
  const relayPort = await freePort()
  process.env[devRelayPortVariable] = String(relayPort)
  // The API runs in a process of its own (api-process.ts), forked before this process loads Vite so it loads
  // @protobase/server while the app's server starts, and started once that one listens; its requests wait for it. An API process that ends while serving, such
  // as on an uncaught error, ends dev too.
  const onApiExit = (code: number) => {
    process.stderr.write(`error: the API process of protobase dev ended with exit code ${code}\n`)
    if (options.onApiExit) return options.onApiExit(code)
    void server.close().then(() => process.exit(code || 1))
  }
  const apiChild = forkApiChild({ projectDir: options.projectDir, extensions, ...(options.cacheDir && { cacheDir: path.join(options.cacheDir, 'api') }) }, onApiExit)
  let apiReady: (child: ApiChild) => void = () => undefined
  const api = new Promise<ApiChild>((resolve) => {
    apiReady = resolve
  })
  // The API's running jobs finish when the server closes, and then the project's own PostgreSQL stops.
  const stopApi = async () => {
    await apiChild.stop()
    database.stop()
  }
  const stopApiOnClose: Plugin = { name: 'protobase-api-process', closeBundle: stopApi }
  const stopApiAndThrow = async (error: Error): Promise<never> => {
    await stopApi()
    throw error
  }
  const { createAppServer } = await import('./app-server')
  const mcp: URL[] = []
  const server = await createAppServer({ ...options, appDir, extensions }, [apiForward(() => api.then((child) => child.port), relayPort, mcp), stopApiOnClose]).catch(stopApiAndThrow)
  const closeAndThrow = async (error: Error): Promise<never> => {
    await server.close()
    throw error
  }
  await server.listen().catch(closeAndThrow)
  const address = server.httpServer?.address()
  const port = typeof address === 'object' && address ? address.port : options.port
  if (server.httpServer) await alsoOnIpv6(server.httpServer as HttpServer, port).catch(closeAndThrow)
  // It loads the API once at its start, so a missing authenticator or a broken config stops startup instead of failing requests.
  const started = await apiChild.start(devAddress(port)).catch(closeAndThrow)
  for (const resource of started.mcpResources) mcp.push(new URL(resource))
  apiReady(started)
  const { anyUsers, authDrift } = started
  out(
    `protobase dev ready at http://localhost:${port}\n` +
      `  project  ${options.projectDir}\n  api      http://localhost:${port}/api/v1 (docs at /api/docs)\n` +
      database.line +
      (options.jobs === false ? '  jobs     off: no jobs run and no events are delivered (--no-jobs)\n' : '') +
      loginLine(anyUsers, process.env.npm_config_user_agent) +
      authDriftLines(authDrift),
  )
  return server
}

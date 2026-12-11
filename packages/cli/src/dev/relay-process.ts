import { once } from 'node:events'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { devHost } from './loopback'
import { startService, type ServiceProcess } from './service-process'

export type RelayProcess = ServiceProcess

/** The address of a relay on the loopback's `port`. */
export const relayUrl = (port: number) => `http://${devHost}:${port}`

/** A port free on the loopback now, which a service listens on next: the relay cannot report a port of its own choosing. */
export const freePort = async () => {
  const server = createServer()
  server.listen(0, devHost)
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

/**
 * Starts the relay `binary` on the loopback's `port`, serving the apps file `apps`, such as `{ apps: [entry] }`, from a
 * folder of its own. Its output goes to the terminal; `onExit` hears of a relay that ends other than through `stop`.
 * The relay gets no other environment than its two variables, and is killed when this process exits.
 */
export const startRelay = async (binary: string, port: number, apps: object, onExit: (code: number | null) => void): Promise<RelayProcess> => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-relay-'))
  const appsFile = path.join(dir, 'apps.json')
  await writeFile(appsFile, JSON.stringify(apps), { mode: 0o600 })
  return startService(binary, [], { PROTOBASE_REALTIME_APPS_FILE: appsFile, PROTOBASE_REALTIME_ADDR: `${devHost}:${port}` }, dir, onExit)
}

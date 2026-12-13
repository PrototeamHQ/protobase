import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'

/** A service protobase dev runs beside its server, such as its relay. */
export type ServiceProcess = {
  /** Ends the service and removes its folder. */
  stop: () => Promise<void>
}

/**
 * Starts `binary` with `args` and no other environment than `env`, its output going to the terminal; `dir`, the folder
 * of the files it was started with, is removed once it ends. `onExit` hears of a service that ends other than through
 * `stop`. It is killed when this process exits.
 */
export const startService = async (binary: string, args: readonly string[], env: Record<string, string>, dir: string, onExit: (code: number | null) => void): Promise<ServiceProcess> => {
  // A process group of its own, as the API process is left out of Ctrl-C: the terminal's SIGINT reaches the dev server,
  // which stops the service itself, so a service ending on its own is always news.
  const child = spawn(binary, args, { env, stdio: ['ignore', 'inherit', 'inherit'], detached: true, windowsHide: true })
  const kill = () => child.kill()
  process.once('exit', kill)
  const removeDir = () => rm(dir, { recursive: true, force: true })
  let stopping = false
  child.once('exit', (code) => {
    process.off('exit', kill)
    if (!stopping) void removeDir().then(() => onExit(code))
  })
  // A binary that cannot run, such as one built for another machine, fails here rather than after startup.
  await once(child, 'spawn').catch(async (error: Error) => {
    process.off('exit', kill)
    await removeDir()
    throw error
  })
  const stop = async () => {
    stopping = true
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGTERM')
      await exited
    }
    await removeDir()
  }
  return { stop }
}

/** A run of a service's binary that exited with another code than 0, with what it wrote. */
export class ServiceRunFailed extends Error {
  constructor(
    readonly code: number | null,
    readonly output: string,
    command: string,
  ) {
    super(`${command} exited with ${code}: ${output}`)
  }
}

/** Runs `binary` with `args` and no other environment than `env` to its end; fails with `ServiceRunFailed` unless it exits with 0. */
export const runService = async (binary: string, args: readonly string[], env: Record<string, string>) => {
  const child = spawn(binary, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const output: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => output.push(chunk))
  child.stderr.on('data', (chunk: Buffer) => output.push(chunk))
  const [code] = (await once(child, 'exit')) as [number | null]
  if (code !== 0) throw new ServiceRunFailed(code, Buffer.concat(output).toString().trim(), `${binary} ${args.join(' ')}`)
}

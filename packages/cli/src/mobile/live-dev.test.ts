import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunChild } from './child-process'
import { mobileDev, type StartDev } from './live-dev'
import { mobileRun, type MobileDeps, type MobileInput } from './run'

// The app's run as one child, Capacitor's `cap run`, through the run it is given.
vi.mock('./run', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./run')>()),
  mobileRun: vi.fn(async (input: MobileInput, _out: unknown, deps: MobileDeps) => {
    await deps.run?.('node', ['cap', 'run', input.platform], { cwd: input.projectDir, env: input.env ?? {} })
  }),
}))

let projectDir = ''
beforeEach(() => {
  projectDir = mkdtempSync(path.join(tmpdir(), 'protobase-live-dev-'))
})
afterEach(() => {
  rmSync(projectDir, { recursive: true, force: true })
  delete process.env.PROTOBASE_DATABASE_URL
  vi.mocked(mobileRun).mockClear()
})

const input = () => ({ projectDir, platform: 'ios' as const, extensions: [] })

// A dev server on port 5173 that records when it closes, and keeps what it calls when its API process ends.
const fakeDev = (events: string[]) => {
  const dev = { onApiExit: (_code: number) => undefined as void }
  const startDev: StartDev = async (onApiExit) => {
    dev.onApiExit = onApiExit
    process.env.PROTOBASE_DATABASE_URL = 'postgres://dev'
    return { port: 5173, close: async () => void events.push('dev closed') }
  }
  return { dev, startDev }
}

// Capacitor's `cap run --live-reload`, which runs until SIGINT, then reverts its config and exits.
const liveCapacitor =
  (events: string[]): RunChild =>
  (_command, _args, { signal }) =>
    new Promise((resolve) => {
      events.push('cap started')
      signal?.addEventListener('abort', () => {
        events.push('cap stopped')
        resolve()
      })
    })

// The command's stop signals, raised by the test.
const stopSignal = () => {
  const signal = { stop: () => undefined as void, listening: false }
  const onStopSignal = (stop: () => void) => {
    signal.stop = stop
    signal.listening = true
    return () => void (signal.listening = false)
  }
  return { signal, onStopSignal }
}

const started = (events: string[]) => vi.waitFor(() => expect(events).toContain('cap started'))

describe('mobileDev', () => {
  it('takes the environment for the app before dev starts, and opens dev on its port', async () => {
    const events: string[] = []
    const { startDev } = fakeDev(events)
    const { signal, onStopSignal } = stopSignal()
    const running = mobileDev(input(), startDev, () => {}, { run: liveCapacitor(events) }, onStopSignal)
    await started(events)
    signal.stop()
    expect(await running).toBe(0)
    const given = vi.mocked(mobileRun).mock.calls[0]?.[0]
    expect(given?.live).toBe(5173)
    expect(given?.env).not.toHaveProperty('PROTOBASE_DATABASE_URL')
    expect(given?.env?.CI).toBe('true')
  })

  it('stops Capacitor first, then the dev server, on Ctrl+C', async () => {
    const events: string[] = []
    const { startDev } = fakeDev(events)
    const { signal, onStopSignal } = stopSignal()
    const running = mobileDev(input(), startDev, () => {}, { run: liveCapacitor(events) }, onStopSignal)
    await started(events)
    signal.stop()
    expect(await running).toBe(0)
    expect(events).toEqual(['cap started', 'cap stopped', 'dev closed'])
    expect(signal.listening).toBe(false)
  })

  it('stops Capacitor, then closes the dev server, when the API process ends, and exits with its code', async () => {
    const events: string[] = []
    const { dev, startDev } = fakeDev(events)
    const { onStopSignal } = stopSignal()
    const running = mobileDev(input(), startDev, () => {}, { run: liveCapacitor(events) }, onStopSignal)
    await started(events)
    dev.onApiExit(3)
    expect(await running).toBe(3)
    expect(events).toEqual(['cap started', 'cap stopped', 'dev closed'])
  })

  it('closes the dev server and fails when Capacitor fails', async () => {
    const events: string[] = []
    const { startDev } = fakeDev(events)
    const { signal, onStopSignal } = stopSignal()
    const failing: RunChild = async () => {
      throw new Error('`node cap run ios` exited with status 1')
    }
    await expect(mobileDev(input(), startDev, () => {}, { run: failing }, onStopSignal)).rejects.toThrow('exited with status 1')
    expect(events).toEqual(['dev closed'])
    expect(signal.listening).toBe(false)
  })

  it('runs no app when dev fails to start', async () => {
    const startDev: StartDev = async () => {
      throw new Error('port 5173 is taken')
    }
    await expect(mobileDev(input(), startDev, () => {}, {}, stopSignal().onStopSignal)).rejects.toThrow('port 5173 is taken')
    expect(mobileRun).not.toHaveBeenCalled()
  })
})

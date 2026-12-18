import { describe, expect, it, vi } from 'vitest'
import { createLiveUpdater } from './live-updater'

class Refused extends Error {}

type Handler = (options: Record<string, unknown>) => unknown

// A bridge whose LiveUpdate answers as the guard does: its own files run, and the origin serves release b, which the
// guard holds, unless a test gives a method a handler of its own.
const bridge = (handlers: Record<string, Handler> = {}) => {
  const calls: Array<[string, Record<string, unknown>]> = []
  const answers: Record<string, Handler> = { getCurrentBundle: () => ({ bundleId: null }), getNextBundle: () => ({ bundleId: null }), downloadBundle: () => ({ bundleId: 'b' }), ...handlers }
  return {
    calls,
    methods: () => calls.map(([method]) => method),
    bridge: {
      Exception: Refused,
      nativePromise: async (plugin: string, method: string, options: object) => {
        expect(plugin).toBe('LiveUpdate')
        calls.push([method, options as Record<string, unknown>])
        return answers[method]?.(options as Record<string, unknown>)
      },
    },
  }
}

const updater = (fake: ReturnType<typeof bridge>) => createLiveUpdater({ bridge: fake.bridge })

describe('createLiveUpdater', () => {
  it('tells the plugin the files it runs started', async () => {
    const fake = bridge()
    await updater(fake).ready()
    expect(fake.methods()).toEqual(['ready'])
  })

  it('has the guard take the release the origin serves, naming nothing, and sets it next without reloading', async () => {
    const fake = bridge()
    await updater(fake).check()
    expect(fake.calls.filter(([method]) => !method.startsWith('get'))).toEqual([
      ['downloadBundle', {}],
      ['setNextBundle', { bundleId: 'b' }],
    ])
  })

  it('sets nothing for the release it runs or runs next, or when the guard names none', async () => {
    for (const [current, next, served] of [['b', null, { bundleId: 'b' }], ['a', 'b', { bundleId: 'b' }], [null, null, {}]] as const) {
      const fake = bridge({ getCurrentBundle: () => ({ bundleId: current }), getNextBundle: () => ({ bundleId: next }), downloadBundle: () => served })
      await updater(fake).check()
      expect(fake.methods(), JSON.stringify([current, next, served])).not.toContain('setNextBundle')
    }
  })

  it('keeps the files it runs when the guard refuses the release, or cannot fetch it', async () => {
    const fake = bridge({
      downloadBundle: () => {
        throw new Refused('LiveUpdate.downloadBundle refused the release')
      },
    })
    await expect(updater(fake).check()).resolves.toBeUndefined()
    expect(fake.methods()).toEqual(['downloadBundle'])
  })

  it('does nothing when the guard refuses every call, as when it refuses to load', async () => {
    const refuse = () => {
      throw new Refused('LiveUpdate refused to load')
    }
    const fake = bridge({ downloadBundle: refuse, getCurrentBundle: refuse, getNextBundle: refuse, reload: refuse })
    await expect(updater(fake).check()).resolves.toBeUndefined()
    expect(await updater(fake).applyNext(() => {})).toBe(false)
  })

  it('throws what is no refusal', async () => {
    const fake = bridge({
      downloadBundle: () => {
        throw new RangeError('bug')
      },
    })
    await expect(updater(fake).check()).rejects.toThrow('bug')
  })

  it('runs one check at a time', async () => {
    let finish = () => {}
    const fake = bridge({ downloadBundle: () => new Promise((resolve) => (finish = () => resolve({ bundleId: 'b' }))) })
    const live = updater(fake)
    const first = live.check()
    const second = live.check()
    expect(second).toBe(first)
    await vi.waitFor(() => expect(fake.methods()).toContain('downloadBundle'))
    finish()
    await first
    expect(fake.methods().filter((method) => method === 'downloadBundle')).toHaveLength(1)
  })

  it('shows the splash before the reload, and hides it again when the reload does not happen', async () => {
    const steps: string[] = []
    const splash = { show: async () => void steps.push('show'), hide: async () => void steps.push('hide') }
    const reloading = bridge({ getCurrentBundle: () => ({ bundleId: 'a' }), getNextBundle: () => ({ bundleId: 'b' }), reload: () => void steps.push('reload') })
    expect(await createLiveUpdater({ bridge: reloading.bridge, splash }).applyNext(() => {})).toBe(true)
    expect(steps).toEqual(['show', 'reload'])
    steps.length = 0
    const refusing = bridge({
      getNextBundle: () => ({ bundleId: 'b' }),
      reload: () => {
        throw new Refused('LiveUpdate.reload refused')
      },
    })
    expect(await createLiveUpdater({ bridge: refusing.bridge, splash }).applyNext(() => {})).toBe(false)
    expect(steps).toEqual(['show', 'hide'])
  })

  it('reloads into the release set next after beforeReload, and leaves telling the plugin it started to that release', async () => {
    const fake = bridge({ getCurrentBundle: () => ({ bundleId: 'a' }), getNextBundle: () => ({ bundleId: 'b' }) })
    const order: string[] = []
    expect(await updater(fake).applyNext(() => void order.push('beforeReload'))).toBe(true)
    expect(order).toEqual(['beforeReload'])
    expect(fake.methods().filter((method) => !method.startsWith('get'))).toEqual(['reload'])
  })

  it("applies nothing when the release set next runs already or is the app's own files", async () => {
    for (const next of ['a', null]) {
      const fake = bridge({ getCurrentBundle: () => ({ bundleId: 'a' }), getNextBundle: () => ({ bundleId: next }) })
      let kept = false
      expect(await updater(fake).applyNext(() => (kept = true))).toBe(false)
      expect(kept).toBe(false)
      expect(fake.methods()).not.toContain('reload')
    }
  })

  it('applies nothing when the guard refuses the reload, and throws what is no refusal', async () => {
    const refusing = bridge({
      getNextBundle: () => ({ bundleId: 'b' }),
      reload: () => {
        throw new Refused('LiveUpdate.reload refused')
      },
    })
    expect(await updater(refusing).applyNext(() => {})).toBe(false)
    const broken = bridge({
      getNextBundle: () => ({ bundleId: 'b' }),
      reload: () => {
        throw new RangeError('bug')
      },
    })
    await expect(updater(broken).applyNext(() => {})).rejects.toThrow('bug')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { readSignInPolicy, saveSignInPolicy } from './policy-store'
import { defaultSignInPolicy } from './sign-in-policy'

// An adapter whose policy table holds `rows`, newest last, counting its reads.
const adapterWith = (rows: Record<string, unknown>[]) => {
  const reads = { count: 0 }
  const adapter = {
    findMany: async () => {
      reads.count += 1
      return rows.slice(-1).reverse() as never[]
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      rows.push(data)
      return data as never
    },
  }
  return { adapter, reads }
}

const saved = { ...defaultSignInPolicy, password: 'forbidden' as const }

afterEach(() => {
  vi.useRealTimers()
})

describe('readSignInPolicy', () => {
  it('reads the newest row once every 5 seconds per adapter', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { adapter, reads } = adapterWith([{ ...saved, createdAt: new Date(0) }])
    expect((await readSignInPolicy(adapter, defaultSignInPolicy)).policy).toEqual(saved)
    vi.advanceTimersByTime(4_999)
    await readSignInPolicy(adapter, defaultSignInPolicy)
    expect(reads.count).toBe(1)
    vi.advanceTimersByTime(1)
    await readSignInPolicy(adapter, defaultSignInPolicy)
    expect(reads.count).toBe(2)
    await readSignInPolicy(adapterWith([]).adapter, defaultSignInPolicy)
    expect(reads.count).toBe(2)
  })

  it('applies a save through the same adapter at the next read', async () => {
    const { adapter, reads } = adapterWith([])
    expect((await readSignInPolicy(adapter, defaultSignInPolicy)).policy).toEqual(defaultSignInPolicy)
    await saveSignInPolicy(adapter, saved, 'admin-1')
    expect(await readSignInPolicy(adapter, defaultSignInPolicy)).toMatchObject({ policy: saved, savedBy: 'admin-1' })
    expect(reads.count).toBe(2)
  })

  it('keeps no failed read', async () => {
    let fail = true
    const adapter = {
      findMany: async () => {
        if (fail) throw new Error('database down')
        return []
      },
    }
    await expect(readSignInPolicy(adapter, defaultSignInPolicy)).rejects.toThrow('database down')
    fail = false
    expect((await readSignInPolicy(adapter, defaultSignInPolicy)).policy).toEqual(defaultSignInPolicy)
  })
})

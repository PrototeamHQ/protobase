import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@protobase/client'
import { f, resource } from '@protobase/schema'
import { saveSetting, valueBeforeSetting, type SettingStore } from './notification-setting'

const refused = (status: number) => new ApiError({ type: 'refused', title: 'Refused', status })

const storeWith = (found: string | undefined, create: () => Promise<unknown>) => {
  const store = { find: vi.fn(async () => found), create: vi.fn(create), update: vi.fn(async () => undefined) } satisfies SettingStore
  return store
}

describe('saveSetting', () => {
  it("changes the reader's setting they have", async () => {
    const store = storeWith(undefined, async () => undefined)
    await saveSetting(store, '7', { muted: true })
    expect(store.update).toHaveBeenCalledWith('7', { muted: true })
    expect(store.create).not.toHaveBeenCalled()
  })

  it('creates one for a reader without', async () => {
    const store = storeWith(undefined, async () => undefined)
    await saveSetting(store, undefined, { level: 'mentions' })
    expect(store.create).toHaveBeenCalledWith({ level: 'mentions' })
    expect(store.update).not.toHaveBeenCalled()
  })

  it('changes the one another tab created first', async () => {
    const store = storeWith('9', () => Promise.reject(refused(409)))
    await saveSetting(store, undefined, { muted: false })
    expect(store.update).toHaveBeenCalledWith('9', { muted: false })
  })

  it('passes on any other refusal, and a taken create it cannot find', async () => {
    await expect(saveSetting(storeWith('9', () => Promise.reject(refused(403))), undefined, {})).rejects.toMatchObject({ status: 403 })
    await expect(saveSetting(storeWith(undefined, () => Promise.reject(refused(409))), undefined, {})).rejects.toMatchObject({ status: 409 })
  })
})

describe('valueBeforeSetting', () => {
  it("is the field's create value, none when the database decides or it has none", () => {
    const levels = ['all', 'mentions', 'nothing']
    const { fields } = resource('settings')
      .table('settings')
      .fields({ id: f.integer(), given: f.enum(levels).default('all'), database: f.enum(levels).dbDefault(), none: f.enum(levels) })
      .primaryKey((r) => r.id)
      .toModel()
    expect(valueBeforeSetting(fields.given)).toBe('all')
    expect(valueBeforeSetting(fields.database)).toBeUndefined()
    expect(valueBeforeSetting(fields.none)).toBeUndefined()
  })
})

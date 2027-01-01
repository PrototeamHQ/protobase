import { describe, expect, it } from 'vitest'
import { createPageOrigins } from './page-origins'

const memoryStorage = () => {
  const values = new Map<string, string>()
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key) }
}
const sams = { reader: 'user:sam', trail: [{ label: 'Leak', href: '/jobs/7' }] }
const kims = { reader: 'user:kim', trail: [{ label: 'Boiler', href: '/jobs/8' }] }

describe('createPageOrigins', () => {
  it('keeps the origin of an entry over a reload', () => {
    const storage = memoryStorage()
    createPageOrigins(storage).save('a', sams)
    expect(createPageOrigins(storage).originOf('a')).toEqual(sams)
  })

  it('leaves nothing behind once cleared', () => {
    const storage = memoryStorage()
    const origins = createPageOrigins(storage)
    origins.save('a', sams)
    origins.clear()
    expect(origins.originOf('a')).toBeUndefined()
    expect(storage.values.size).toBe(0)
  })

  it("forgets one reader's trails for another, as they arrive or store one of their own", () => {
    const storage = memoryStorage()
    const origins = createPageOrigins(storage)
    origins.save('a', sams)
    origins.keepOnly('user:sam')
    expect(origins.originOf('a')).toEqual(sams)
    origins.keepOnly('user:kim')
    expect(storage.values.size).toBe(0)
    origins.save('a', sams)
    origins.save('b', kims)
    expect(origins.originOf('a')).toBeUndefined()
    expect(origins.originOf('b')).toEqual(kims)
  })

  it('forgets the origin of an entry that has none any more', () => {
    const origins = createPageOrigins(memoryStorage())
    origins.save('a', sams)
    origins.save('a', undefined)
    expect(origins.originOf('a')).toBeUndefined()
  })

  it('keeps the fifty most recent', () => {
    const origins = createPageOrigins(memoryStorage())
    for (let entry = 0; entry <= 50; entry += 1) origins.save(`${entry}`, sams)
    expect(origins.originOf('0')).toBeUndefined()
    expect(origins.originOf('1')).toEqual(sams)
  })

  it('starts empty from a storage that holds something else', () => {
    const storage = memoryStorage()
    storage.setItem('protobase:page-origins', '{}')
    expect(createPageOrigins(storage).originOf('a')).toBeUndefined()
  })
})

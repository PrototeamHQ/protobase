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
    expect(origins.originOf('a')).toBeUndefined()
    expect([...storage.values.values()].join()).not.toContain('Leak')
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

  it.each(['{}', 'null', 'not json', '{"reader":"user:sam","trails":[null]}', '{"reader":"user:sam","trails":[["a",[null]]]}', '{"reader":"user:sam","trails":[["a",[{"label":"Leak","href":"//"}]]]}', '{"reader":1,"trails":[]}'])('starts empty from a storage that holds %s', (raw) => {
    const storage = memoryStorage()
    storage.setItem('protobase:page-origins', raw)
    const origins = createPageOrigins(storage)
    expect(origins.originOf('a')).toBeUndefined()
    origins.save('a', sams)
    expect(createPageOrigins(storage).originOf('a')).toEqual(sams)
  })
})

describe('a page the browser brings back', () => {
  // Two documents of one tab: the one brought back, and the one the tab showed meanwhile
  const documents = () => {
    const storage = memoryStorage()
    const old = createPageOrigins(storage)
    old.keepOnly('user:sam')
    return { storage, old, meanwhile: createPageOrigins(storage) }
  }

  it('stores nothing for a reader who signed out meanwhile, even one who had no trail yet', () => {
    const { storage, old, meanwhile } = documents()
    meanwhile.clear()
    old.restored()
    old.keepOnly('user:sam')
    old.save('b', sams)
    expect(old.originOf('b')).toBeUndefined()
    expect(storage.values.size).toBe(0)
  })

  it("leaves the next reader's trails alone, and shows them to that reader only", () => {
    const { old, meanwhile } = documents()
    old.save('a', sams)
    meanwhile.keepOnly('user:kim')
    meanwhile.save('k', kims)
    old.restored()
    expect(old.originOf('a')).toBeUndefined()
    old.save('b', sams)
    old.keepOnly('user:sam')
    old.keepOnly('user:kim')
    expect(old.originOf('k')).toEqual(kims)
    expect(old.originOf('b')).toBeUndefined()
  })

  it('takes over what the same reader did meanwhile', () => {
    const { old, meanwhile } = documents()
    meanwhile.save('a', sams)
    old.restored()
    expect(old.originOf('a')).toEqual(sams)
  })
})

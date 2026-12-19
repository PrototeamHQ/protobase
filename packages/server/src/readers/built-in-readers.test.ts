import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { buildRegistry } from '../registry'
import { builtInReaders } from './built-in-readers'

const conversations = resource('conversations')
  .table('conversations')
  .fields({ id: f.integer(), member_ids: f.json() })
  .primaryKey((r) => r.id)

describe('the reader fields the framework adds', () => {
  it("adds the members title a view asks for to its resource, readable by whoever reads the members", () => {
    const registry = buildRegistry([conversations], builtInReaders([view<typeof conversations>('conversations').titleFrom('members', (r) => [r.member_ids]).toModel()]))
    const entry = registry.find('conversations')!
    expect(entry.model.readers?.member_ids_names).toMatchObject({ type: 'text', readOnly: true, nullable: true, reader: { reads: ['member_ids'] } })
    expect(Object.keys(entry.readers)).toEqual(['member_ids_names'])
    expect(entry.addedReaders).toEqual(['member_ids_names'])
  })

  it('adds none for a view without it, and refuses a field that has its name', () => {
    expect(buildRegistry([conversations], builtInReaders([view<typeof conversations>('conversations').toModel()])).find('conversations')!.model.readers).toBeUndefined()
    const named = resource('conversations').table('conversations').fields({ id: f.integer(), member_ids: f.json(), member_ids_names: f.text() }).primaryKey((r) => r.id)
    expect(() => buildRegistry([named], builtInReaders([view<typeof named>('conversations').titleFrom('members', (r) => [r.member_ids]).toModel()]))).toThrow('has a field named "member_ids_names"')
  })
})

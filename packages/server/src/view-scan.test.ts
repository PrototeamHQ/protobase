import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { checkViews } from './check-views'
import type { Registry } from './registry'

const parts = resource('parts')
  .table('parts')
  .fields({ id: f.integer(), code: f.text().filterable(), note: f.text(), secret: f.text().sensitive() })
  .primaryKey((r) => r.id)
const moves = resource('moves')
  .table('moves')
  .fields({ id: f.integer(), part_id: f.relation('parts'), serial: f.text(), pin: f.text().sensitive(), amount: f.integer() })
  .primaryKey((r) => r.id)
const registry = { entries: [parts, moves].map((built) => ({ name: built.toModel().name, model: built.toModel() })) } as unknown as Registry

const check = (fields: Parameters<ReturnType<typeof view<typeof moves>>['fields']>[0]) => () => checkViews(registry, [view<typeof moves>('moves').fields(fields).toModel()])

describe('fields that scan a code', () => {
  it('takes a text, and a relation with the field that holds the code', () => {
    expect(check((r) => ({ serial: r.serial.scan(), part_id: r.part_id.scan({ by: 'code' }) }))).not.toThrow()
    expect(check((r) => ({ serial: r.serial.multiline().scan() }))).not.toThrow()
  })

  it('refuses a field a code cannot fill', () => {
    expect(check((r) => ({ amount: r.amount.scan() }))).toThrow('scan of "amount" needs a text or relation field, not integer')
    expect(check((r) => ({ pin: r.pin.scan() }))).toThrow('scan of "pin" needs a field that is not sensitive')
    expect(check((r) => ({ serial: r.serial.markdown().scan() }))).toThrow('scan of "serial" needs plain text, not markdown or HTML')
    expect(check((r) => ({ serial: r.serial.scan({ by: 'code' }) }))).toThrow('scan of "serial" takes the code itself')
  })

  it('refuses a relation without a field to look the code up by, or with one it cannot', () => {
    expect(check((r) => ({ part_id: r.part_id.scan() }))).toThrow('scan of "part_id" needs the field that holds the code')
    expect(check((r) => ({ part_id: r.part_id.scan({ by: 'ean' }) }))).toThrow('scan of "part_id" names field "ean", which parts does not have')
    expect(check((r) => ({ part_id: r.part_id.scan({ by: 'note' }) }))).toThrow('scan of "part_id" names "note" of parts, which needs to be a filterable text field that is not sensitive')
  })
})

import { describe, expect, it } from 'vitest'
import type { ActionModel } from '@protobase/schema'
import type { LayoutRecord } from '../pages/record-scope'
import { askedOver } from './asked-over'

const archive = { name: 'archive', label: 'Archive', run: { kind: 'update', values: { archived: true } }, confirm: { title: 'Archive a paid order?' }, confirmWhen: 'paid = true' } as unknown as ActionModel
const order = (paid: boolean) => ({ record: { id: 1, paid, archived: false } }) as unknown as LayoutRecord

describe('askedOver', () => {
  it('asks once when its confirmWhen holds on any record of the selection', () => {
    expect(askedOver(archive, [order(false), order(true)]).confirm).toEqual({ title: 'Archive a paid order?' })
  })

  it('asks nothing when it holds on none of them', () => {
    const quiet = askedOver(archive, [order(false), order(false)])
    expect(quiet.confirm).toBeUndefined()
    expect(quiet.confirmWhen).toBeUndefined()
  })
})

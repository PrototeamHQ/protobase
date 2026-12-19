import { describe, expect, it } from 'vitest'
import { ApiError } from '@protobase/client'
import type { TreeRecord } from './blocking-tree'
import { deleteInRounds } from './delete-rounds'

const record = (id: string): TreeRecord => ({ id, resource: id.split('/')[0]!, key: id.split('/')[1]!, parts: [id.split('/')[1]!], parent: '' })
const records = ['lines/1', 'lines/2', 'orders/1', 'orders/2'].map(record)
const forbidden = () => new ApiError({ type: 'urn:protobase:problem:access-denied', title: 'Forbidden', status: 403, detail: 'You may not delete lines' })

describe('deleteInRounds', () => {
  it('starts a round only once every record of the one before is done', async () => {
    const events: string[] = []
    let release = () => {}
    const slow = new Promise<void>((resolve) => { release = resolve })
    const removing = deleteInRounds([['lines/1', 'lines/2'], ['orders/1']], records, async ({ id }) => {
      events.push(`start ${id}`)
      if (id === 'lines/2') await slow
      events.push(`done ${id}`)
    }, () => undefined)
    await Promise.resolve()
    expect(events).toEqual(['start lines/1', 'done lines/1', 'start lines/2'])
    release()
    expect(await removing).toEqual([])
    expect(events).toEqual(['start lines/1', 'done lines/1', 'start lines/2', 'done lines/2', 'start orders/1', 'done orders/1'])
  })

  it('keeps a record the API refuses, goes on with the rest and gives the refusals', async () => {
    const deleted: string[] = []
    const failures = await deleteInRounds([['lines/1', 'lines/2'], ['orders/1', 'orders/2']], records, async ({ id }) => {
      if (id === 'lines/2') throw forbidden()
    }, ({ id }) => deleted.push(id))
    expect(failures).toEqual([{ record: record('lines/2'), message: 'You may not delete lines' }])
    expect(deleted).toEqual(['lines/1', 'orders/1', 'orders/2'])
  })

  it('stops at an error that is no refusal', async () => {
    const broken = new Error('network down')
    await expect(deleteInRounds([['lines/1']], records, async () => { throw broken }, () => undefined)).rejects.toBe(broken)
  })
})

import { describe, expect, it } from 'vitest'
import type { TreeRecord } from './blocking-tree'
import { deleteInRounds } from './delete-rounds'

const record = (id: string): TreeRecord => ({ id, resource: id.split('/')[0]!, key: id.split('/')[1]!, parts: [id.split('/')[1]!], parent: '' })
const records = ['lines/1', 'lines/2', 'orders/1'].map(record)

describe('deleteInRounds', () => {
  it('starts a round only once every record of the one before is deleted', async () => {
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
    await removing
    expect(events).toEqual(['start lines/1', 'done lines/1', 'start lines/2', 'done lines/2', 'start orders/1', 'done orders/1'])
  })

  it('counts each deleted record and stops at the first refusal', async () => {
    let deleted = 0
    const refused = new Error('refused')
    const removing = deleteInRounds([['lines/1'], ['orders/1']], records, async ({ id }) => {
      if (id === 'orders/1') throw refused
    }, () => { deleted += 1 })
    await expect(removing).rejects.toBe(refused)
    expect(deleted).toBe(1)
  })
})

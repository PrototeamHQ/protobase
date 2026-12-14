import { describe, expect, it } from 'vitest'
import { batchIds } from './outbox-batch'

const row = (id: number, transaction: number, size: number) => ({ id: String(id), transaction: String(transaction), size })

describe('batchIds', () => {
  it('takes rows until the ones before take the bytes, the first always', () => {
    expect(batchIds([row(1, 1, 3), row(2, 2, 3), row(3, 3, 3)], 6)).toEqual(['1', '2'])
    expect(batchIds([row(1, 1, 10), row(2, 2, 1)], 4)).toEqual(['1'])
    expect(batchIds([], 4)).toEqual([])
  })

  it('goes on to the last row of each transaction it took, and of those it took on the way', () => {
    // An insert, update and delete of one record in one transaction, each of 2 MiB, against a 4 MiB bound.
    expect(batchIds([row(1, 1, 2), row(2, 1, 2), row(3, 1, 2), row(4, 2, 2)], 4)).toEqual(['1', '2', '3'])
    // Transactions 1 and 2 interleave, so taking the rest of 1 takes part of 2, and then the rest of it.
    expect(batchIds([row(1, 1, 5), row(2, 2, 1), row(3, 1, 1), row(4, 2, 1), row(5, 3, 1)], 4)).toEqual(['1', '2', '3', '4'])
  })
})

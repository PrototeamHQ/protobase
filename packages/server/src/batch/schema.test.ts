import { describe, expect, it } from 'vitest'
import { batchBody } from './schema'

describe('batchBody', () => {
  const create = { op: 'create', resource: 'folders', data: { title: 'one' } }

  it('accepts `{ ops }` and rejects `{ operations }`', () => {
    expect(batchBody.safeParse({ ops: [create] }).success).toBe(true)
    expect(batchBody.safeParse({ operations: [create] }).success).toBe(false)
  })
})

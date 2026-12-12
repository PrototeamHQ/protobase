import { describe, expect, it } from 'vitest'
import { PayloadTooLarge } from '../jobs/payload-size'
import { recurs, timeoutRecursFrom } from './recurring-error'

const databaseError = (message: string, code: string) => Object.assign(new Error(message), { code })

describe('recurs', () => {
  it('takes a size limit of the database or a job as recurring from the first try', () => {
    expect(recurs(databaseError('total size of jsonb array elements exceeds the maximum of 268435455 bytes', '54000'), 1)).toBe(true)
    expect(recurs(databaseError('stack depth limit exceeded', '54001'), 1)).toBe(true)
    expect(recurs(new PayloadTooLarge('Job "webhooks.deliver" has a payload of 2000000 bytes as JSON'), 1)).toBe(true)
  })

  it('takes a statement timeout as recurring only once the dispatch failed before', () => {
    const stopped = databaseError('canceling statement due to statement timeout', '57014')
    expect(recurs(stopped, timeoutRecursFrom - 1)).toBe(false)
    expect(recurs(stopped, timeoutRecursFrom)).toBe(true)
  })

  it('leaves any other error to retry the whole batch', () => {
    expect(recurs(databaseError('could not serialize access', '40001'), 10)).toBe(false)
    expect(recurs(new Error('connection terminated'), 10)).toBe(false)
    expect(recurs(undefined, 10)).toBe(false)
  })
})

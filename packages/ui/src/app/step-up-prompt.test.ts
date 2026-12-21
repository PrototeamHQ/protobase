import { describe, expect, it } from 'vitest'
import { ApiError } from '@protobase/client'
import { StepUpDeclined, withStepUp } from './step-up-prompt'

const refusal = () => new ApiError({ type: 'urn:protobase:problem:strong-sign-in-required', title: 'Forbidden', status: 403, minutes: 5 })

describe('withStepUp', () => {
  it('asks once the server wants a recent strong sign-in, then sends the call again', async () => {
    const asked: number[] = []
    let calls = 0
    const call = async () => {
      calls += 1
      if (calls === 1) throw refusal()
      return 'archive'
    }
    expect(await withStepUp(async (minutes) => (asked.push(minutes), true), 'Download archive', call)).toBe('archive')
    expect([asked, calls]).toEqual([[5], 2])
  })

  it('stops quietly when the person does not confirm, and lets any other refusal through as it is', async () => {
    await expect(withStepUp(async () => false, 'Download archive', async () => Promise.reject(refusal()))).rejects.toBeInstanceOf(StepUpDeclined)
    const other = new Error('boom')
    await expect(withStepUp(async () => true, 'Download archive', async () => Promise.reject(other))).rejects.toBe(other)
  })
})

import { describe, expect, it } from 'vitest'
import { ApiError, createClient, FailedCall, NetworkError } from '@protobase/client'
import { isLostAnswer } from './lost-answer'

describe('isLostAnswer', () => {
  it("is the client's own request without an answer, not a refusal nor a bug's TypeError", async () => {
    const offline = createClient({ baseUrl: 'https://app.example/api/v1', fetch: async () => Promise.reject(new TypeError('Failed to fetch')) })
    const failure = await offline.create('notes', {}).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(FailedCall)
    expect(isLostAnswer(failure)).toBe(true)
    expect(isLostAnswer(new NetworkError())).toBe(true)
    expect(isLostAnswer(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false)
    expect(isLostAnswer(new ApiError({ type: 'about:blank', title: 'Conflict', status: 409 }))).toBe(false)
  })
})

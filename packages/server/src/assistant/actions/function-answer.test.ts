import { describe, expect, it } from 'vitest'
import { badRequest, forbidden } from '../../problem'
import { functionAnswer, thrownAnswer } from './function-answer'

const problem = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/problem+json' } })

describe('functionAnswer', () => {
  it("is a function's JSON, or null without a body", async () => {
    expect(await functionAnswer('preview', Response.json({ number: 'F-7' }))).toEqual({ ok: true, value: { number: 'F-7' } })
    expect(await functionAnswer('send', new Response(null, { status: 204 }))).toEqual({ ok: true, value: null })
  })

  it("is the problem it answers below 500, its slug from its type and each error that says what is wrong", async () => {
    const answer = await functionAnswer('send', problem(422, { type: 'urn:protobase:problem:name-mismatch', title: 'Unprocessable', detail: 'The name does not match', errors: [{ field: 'name', code: 'name-mismatch', params: { name: 'Shop' }, message: 'Type Shop' }, { nope: true }] }))
    expect(answer).toEqual({ ok: false, slug: 'name-mismatch', message: 'The name does not match', errors: [{ field: 'name', code: 'name-mismatch', params: { name: 'Shop' }, message: 'Type Shop' }] })
  })

  it("is a plain 422 that names its inputs' messages as an invalid-input problem, each message by its input", async () => {
    const answer = await functionAnswer('verify', Response.json({ errors: { pin: 'Wrong PIN', phone: 'Unknown number' } }, { status: 422 }))
    expect(answer).toEqual({ ok: false, slug: 'invalid-input', message: 'Wrong PIN; Unknown number', errors: [{ field: 'pin', message: 'Wrong PIN' }, { field: 'phone', message: 'Unknown number' }] })
    expect(await functionAnswer('verify', Response.json({ errors: { pin: 3 } }, { status: 422 }))).toMatchObject({ slug: 'status-422', errors: [] })
  })

  it('throws a failure at 500 or above, which the server reports rather than shows', async () => {
    await expect(functionAnswer('send', problem(500, { detail: 'secret stack' }))).rejects.toThrow('The function "send" failed with status 500')
  })
})

describe('thrownAnswer', () => {
  it("is a thrown problem below 500 as its route answers it, and throws anything else on", () => {
    expect(thrownAnswer(forbidden('function-forbidden', 'You may not call the function "send"'))).toEqual({ ok: false, slug: 'function-forbidden', message: 'You may not call the function "send"', errors: [] })
    expect(thrownAnswer(badRequest('invalid', 'Bad', { errors: [{ field: 'name', message: 'Required' }] }))).toMatchObject({ errors: [{ field: 'name', message: 'Required' }] })
    expect(() => thrownAnswer(new Error('boom'))).toThrow('boom')
  })
})

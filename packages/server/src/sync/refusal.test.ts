import { describe, expect, it } from 'vitest'
import type { SyncPush, SyncRule } from '@protobase/schema'
import { OwnCodeError } from './own-code'
import { refusalOf, refusedFields } from './refusal'
import { sourceBody } from './source-body'
import { SourceError } from './source-error'
import type { Synced } from './synced'

const map: Record<string, SyncRule> = {
  first_name: 'name.first', last_name: { from: 'name.last' }, phones: { from: (row) => row.phones.join(','), to: (value: string) => ({ phones: value.split(',') }) }, score: 'score',
}
const synced = (refusal?: SyncPush['refusal']) => ({ sync: { map, push: { ...(refusal && { refusal }) } } }) as unknown as Synced

const sent = { first_name: 'Ada', last_name: 'L', score: 500 }
const refused = (body: unknown, status = 422) => new SourceError('refused', `PATCH contacts/1: ${status} ...`, { status, body })

describe('sourceBody', () => {
  it('puts each field where the source has it, those with one parent together', () => {
    expect(sourceBody(synced(), { first_name: 'Ada', last_name: 'L', phones: '1,2', score: null })).toEqual({ name: { first: 'Ada', last: 'L' }, phones: ['1', '2'], score: null })
  })

  it('tells the field whose own code fails on its value', () => {
    expect(() => sourceBody(synced(), { first_name: 'Ada', phones: null })).toThrow(expect.objectContaining({ name: 'OwnCodeError', field: 'phones', cause: expect.any(TypeError) }))
  })
})

describe('refusedFields', () => {
  it('has the reason of each field the answer names, by its path in the row or one above it', () => {
    expect(refusedFields(synced(({ body }) => ({ reason: 'No', fields: body })), sent, refused({ score: 'Too high' }))).toEqual({ score: 'Too high' })
    expect(refusedFields(synced(({ body }) => ({ reason: 'No', fields: body })), sent, refused({ name: 'Too long' }))).toEqual({ first_name: 'Too long', last_name: 'Too long' })
  })

  it('is about every field when the answer names none that was sent', () => {
    expect(refusedFields(synced(({ body }) => ({ reason: 'No', fields: body })), { score: 5 }, refused({ stage: 'Unknown' }))).toEqual({ score: 'No' })
  })

  it('tells that the app could not read the answer', () => {
    expect(() => refusedFields(synced(({ body }) => ({ reason: body.errors[0] })), { score: 5 }, refused({ error: 'No' }))).toThrow(OwnCodeError)
  })

  it('has the words of the answer, or of the error without one, when the app reads no reason', () => {
    expect(refusedFields(synced(), { score: 5 }, refused({ error: 'No' }))).toEqual({ score: '{"error":"No"}' })
    expect(refusedFields(synced(), { score: 5 }, refused('Bad value'))).toEqual({ score: 'Bad value' })
    expect(refusedFields(synced(() => ({ reason: 'never asked' })), { score: 5 }, new SourceError('refused', 'No id in the answer'))).toEqual({ score: 'No id in the answer' })
  })
})

describe('the reason of a refusal', () => {
  const reasonOf = (reason: any) => refusedFields(synced(() => ({ reason })), { score: 5 }, refused({ detail: 'No' }))['score']

  it('is what the answer says where the app finds none in it, and a list as it is', () => {
    expect([undefined, null, ''].map(reasonOf)).toEqual(Array(3).fill('{"detail":"No"}'))
    expect(reasonOf(['Too high', 'Not whole'])).toBe('["Too high","Not whole"]')
    expect(refusedFields(synced(() => ({ reason: 'No', fields: { score: undefined } }) as any), { score: 5 }, refused({ detail: 'No' }))).toEqual({ score: '{"detail":"No"}' })
  })

  it('is one line of at most 1,000 characters that the database takes', () => {
    expect(reasonOf('Too\u0000 high.\r\n\tAt most 100.')).toBe('Too high. At most 100.')
    expect(reasonOf('x'.repeat(5000))).toHaveLength(1000)
    // Cut in the middle of a character of two halves, or sent as one half.
    expect(reasonOf(`${'x'.repeat(999)}😀`)).toBe('x'.repeat(999))
    expect(refused('a\u0000b').message).not.toMatch(/\p{Cc}/u)
  })
})

describe('refusalOf', () => {
  it('tells a value, a right and a missing record apart', () => {
    expect([400, 401, 403, 404, 410, 422].map((status) => refusalOf(refused('', status)))).toEqual(['invalid', 'forbidden', 'forbidden', 'gone', 'gone', 'invalid'])
  })
})

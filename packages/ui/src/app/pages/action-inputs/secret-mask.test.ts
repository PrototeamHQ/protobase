import { describe, expect, it } from 'vitest'
import { ApiError } from '@protobase/client'
import type { ActionInputModel } from '@protobase/schema'
import { inputErrors } from './input-errors'
import { maskSecrets, maskedFailure, maskedFormErrors, maskedMessages, secretAnswers } from './secret-mask'

const inputs: ActionInputModel[] = [
  { name: 'label', kind: 'text', label: 'Label', required: true },
  { name: 'api_key', kind: 'secret', label: 'API key', required: true },
]

describe('secret masking', () => {
  const secrets = secretAnswers(inputs, { label: 'Main', api_key: 'sk-"live"-42' })

  it('takes only the answers of secret inputs', () => {
    expect(secrets).toEqual(['sk-"live"-42'])
    expect(secretAnswers(inputs, { label: 'Main', api_key: null })).toEqual([])
  })

  it('masks a secret a call echoes in its error, its input messages and an API problem', () => {
    const plain = maskedFailure(new Error('Key sk-"live"-42 was refused'), secrets) as Error
    expect(plain.message).toBe('Key •••••• was refused')
    const refusal = new ApiError({ type: 'urn:protobase:problem:invalid', title: 'Invalid', status: 400, errors: [{ field: 'api_key', message: 'sk-"live"-42 is no key' }] })
    const connect = { name: 'connect', label: 'Connect', bulk: false, inputs, run: { kind: 'ai' as const, writes: 'label', prompt: 'Check' } }
    expect(maskedMessages(inputErrors(refusal, connect), secrets)).toEqual({ api_key: '•••••• is no key' })
    const api = maskedFailure(new ApiError({ type: 'urn:protobase:problem:invalid', title: 'Invalid', status: 400, detail: 'Bad key sk-"live"-42' }), secrets)
    expect(api).toBeInstanceOf(ApiError)
    expect((api as ApiError).message).toBe('Bad key ••••••')
  })

  it('masks a longer secret whole when a shorter one is part of it, and two that overlap together', () => {
    expect(maskSecrets('x=abcdef1234', ['abc', 'abcdef1234'])).toBe('x=••••••')
    expect(maskSecrets('x=abcXdef y', ['abcX', 'Xdef'])).toBe('x=•••••• y')
    expect(maskSecrets('a sk b sk', ['sk'])).toBe('a •••••• b ••••••')
  })

  it('leaves a failure as it is when no secret was answered', () => {
    const error = new Error('Main is taken')
    expect(maskedFailure(error, [])).toBe(error)
  })

  it("masks a secret in a form's errors: their messages, text params and failures", () => {
    const failure = new Error('Key sk-"live"-42 was refused')
    const errors = [
      { field: 'api_key', message: 'sk-"live"-42 is no key' },
      { code: 'refused', params: { key: 'sk-"live"-42', tries: 3 }, message: 'Refused' },
      { message: 'Key sk-"live"-42 was refused', failure },
    ]
    const masked = maskedFormErrors(errors, secrets)
    expect(masked.map((error) => error.message)).toEqual(['•••••• is no key', 'Refused', 'Key •••••• was refused'])
    expect(masked[1]!.params).toEqual({ key: '••••••', tries: 3 })
    expect((masked[2]!.failure as Error).message).toBe('Key •••••• was refused')
    expect(maskedFormErrors(errors, [])).toBe(errors)
  })
})

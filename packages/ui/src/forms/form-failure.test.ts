import { describe, expect, it } from 'vitest'
import { ApiError, type ProblemError } from '@protobase/client'
import { formFailure } from './form-failure'

const refused = (...errors: ProblemError[]) => new ApiError({ type: 'urn:protobase:problem:invalid-record', title: 'Bad Request', status: 400, detail: 'The request body is invalid', errors })
const email: ProblemError = { field: 'email', code: 'invalid-record', message: 'Enter an email address' }
const message: ProblemError = { field: 'message', code: 'required', message: 'Say what is broken' }
const shows = (field: string) => field === 'email'

describe('where a refused form says what is wrong', () => {
  it('says a problem of a shown field under it alone', () => {
    expect(formFailure(refused(email), shows)).toEqual({ underFields: true })
  })

  it('says one of a field that is hidden, or that the form does not ask, above Send', () => {
    const error = refused(message)
    expect(formFailure(error, shows)).toEqual({ underFields: false, above: { error } })
  })

  it('says each where it can be seen when both are wrong', () => {
    expect(formFailure(refused(email, message, { field: '_record', code: 'invalid-record', message: 'Sent twice' }), shows)).toEqual({ underFields: true, above: { messages: ['Say what is broken', 'Sent twice'] } })
  })

  it('says anything else above Send', () => {
    const error = new Error('No answer')
    expect(formFailure(error, shows)).toEqual({ underFields: false, above: { error } })
  })
})

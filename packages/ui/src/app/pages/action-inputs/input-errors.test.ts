import { describe, expect, it } from 'vitest'
import { ApiError, type ProblemError } from '@protobase/client'
import type { ActionInputModel, ActionModel } from '@protobase/schema'
import { ActionInputError, inputErrors } from './input-errors'

const inputs: ActionInputModel[] = [
  { name: 'email', kind: 'text', label: 'Email', required: true },
  { name: 'reason', kind: 'text', label: 'Reason', required: true },
]
const handled = { name: 'invite', label: 'Invite', bulk: false, inputs }
const writing = (run: ActionModel['run']) => ({ ...handled, run })
const invalid = (errors: ProblemError[]) => new ApiError({ type: 'urn:protobase:problem:invalid-record', title: 'Invalid', status: 400, errors })

describe('inputErrors', () => {
  it("takes an ActionInputError's messages for the inputs it names", () => {
    expect(inputErrors(new ActionInputError({ email: 'No user has this address', other: 'x' }), handled)).toEqual({ email: 'No user has this address' })
  })

  it("takes an API error's messages whose field is an input's name", () => {
    const error = invalid([{ field: 'reason', message: 'Too short' }, { message: 'No field' }, { field: 'plan', message: 'Unknown' }])
    expect(inputErrors(error, handled)).toEqual({ reason: 'Too short' })
  })

  it("takes a create or update action's messages only by the input the server names, the first for each", () => {
    const error = invalid([
      { field: 'inputs', path: ['name'], input: 'email', message: 'Not an address' },
      { field: 'inputs', path: ['name'], input: 'email', message: 'Too long' },
      { field: 'reason', message: 'About the record, not the input' },
    ])
    expect(inputErrors(error, writing({ kind: 'create', resource: 'invites', values: { inputs: { name: '{{@form.email}}' } } }))).toEqual({ email: 'Not an address' })
    expect(inputErrors(error, writing({ kind: 'update', values: { note: '{{reason}}' } }))).toEqual({ email: 'Not an address' })
  })

  it('takes nothing from another failure', () => {
    expect(inputErrors(new Error('Network down'), handled)).toEqual({})
  })
})

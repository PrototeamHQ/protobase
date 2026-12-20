import { describe, expect, it } from 'vitest'
import { withInputErrors, type InputAt } from './action-input-errors'
import { badRequest, notFound } from './problem'

// An action that wrote input `name` into `inputs.name` and input `note` into `note`
const inputAt: InputAt = (field, path) => (field === 'note' ? 'note' : field === 'inputs' && path[0] === 'name' ? 'name' : undefined)

const refused = (errors: unknown[]) => async () => {
  throw badRequest('invalid-record', 'The request body is invalid', { errors })
}

describe('withInputErrors', () => {
  it('names the input that filled the field, or the key inside it, each error is about', async () => {
    const run = refused([
      { field: 'inputs', path: ['name'], code: 'invalid-record', message: 'Ends in .qcow2' },
      { field: 'note', code: 'invalid-value', message: 'Too long', params: { max: 10 } },
      { field: 'inputs', path: ['capacity_gib'], code: 'invalid-record', message: 'Too big' },
      { field: '_record', code: 'invalid-record', message: 'Not now' },
    ])
    await expect(withInputErrors(inputAt, run)).rejects.toMatchObject({
      status: 400,
      slug: 'invalid-record',
      extras: {
        errors: [
          { field: 'inputs', path: ['name'], code: 'invalid-record', message: 'Ends in .qcow2', input: 'name' },
          { field: 'note', code: 'invalid-value', message: 'Too long', params: { max: 10 }, input: 'note' },
          { field: 'inputs', path: ['capacity_gib'], code: 'invalid-record', message: 'Too big' },
          { field: '_record', code: 'invalid-record', message: 'Not now' },
        ],
      },
    })
  })

  it('throws a problem without errors, and any other failure, as it is', async () => {
    const missing = notFound('No such record')
    await expect(withInputErrors(inputAt, () => Promise.reject(missing))).rejects.toBe(missing)
    const other = new Error('offline')
    await expect(withInputErrors(inputAt, () => Promise.reject(other))).rejects.toBe(other)
  })

  it('resolves to what the write resolves to', async () => {
    await expect(withInputErrors(inputAt, async () => 7)).resolves.toBe(7)
  })
})

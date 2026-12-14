import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { z } from 'zod'
import { HttpProblem } from '../problem'
import { validate, type StandardSchema } from './validate'

const problemOf = (check: () => unknown) => {
  try {
    check()
  } catch (error) {
    if (error instanceof HttpProblem) return { status: error.status, slug: error.slug, detail: error.detail, ...error.extras }
    throw error
  }
  throw new Error('No problem was thrown')
}

describe('validate', () => {
  it('answers the value as the schema parsed it, typed by it', () => {
    const id = validate(z.coerce.number().int().positive(), '7')
    expect(id).toBe(7)
    expectTypeOf(id).toEqualTypeOf<number>()
  })

  it('refuses a value the schema refuses as a 400 invalid-body problem, or with the code given', () => {
    const schema = z.object({ id: z.number().int() })
    expect(problemOf(() => validate(schema, { id: 1.5 }))).toMatchObject({
      status: 400,
      slug: 'invalid-body',
      detail: expect.stringMatching(/^The request is invalid: id: /),
      errors: [{ field: 'id', message: expect.any(String) }],
    })
    expect(problemOf(() => validate(z.coerce.number().int().positive(), '0', 'invalid-query'))).toMatchObject({ status: 400, slug: 'invalid-query', detail: expect.stringMatching(/^The request is invalid: Too small/) })
  })

  it('refuses a schema that checks asynchronously', () => {
    const later: StandardSchema<number> = { '~standard': { version: 1, validate: async () => ({ value: 1 }) } }
    expect(() => validate(later, 1)).toThrow('takes a schema that checks synchronously')
  })

  it('leaves no unhandled rejection when the asynchronous check it refuses fails later', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const failing: StandardSchema<number> = { '~standard': { version: 1, validate: () => Promise.reject(new Error('late')) } }
    expect(() => validate(failing, 1)).toThrow('takes a schema that checks synchronously')
    await new Promise((resolve) => setTimeout(resolve, 10))
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })
})

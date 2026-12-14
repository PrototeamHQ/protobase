import { Hono } from 'hono'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { z } from 'zod'
import { HttpProblem } from '../problem'
import { defineFunction, toApiFunction, type FunctionContext, type FunctionHandler } from './define-function'

const handler = () => new Response('hi')

describe('toApiFunction', () => {
  it('takes defineFunction(...), a bare handler or a Hono app, the last two protected', () => {
    const defined = defineFunction({ public: true }, handler)
    expect(toApiFunction('hook', defined)).toBe(defined)
    expect(toApiFunction('hello', handler)).toEqual({ kind: 'function', options: {}, handler })
    const app = new Hono()
    expect(toApiFunction('shop', app)).toEqual({ kind: 'function', options: {}, handler: app })
    expect(defineFunction({ roles: ['admin'] }, app)).toEqual({ kind: 'function', options: { roles: ['admin'] }, handler: app })
  })

  it('refuses anything else, and a name that is no URL segment', () => {
    expect(() => toApiFunction('hello', { default: handler })).toThrow('The function "hello" must default-export defineFunction(...), a (request, context) handler or a Hono app')
    expect(() => toApiFunction('hello', undefined)).toThrow('must default-export')
    expect(() => toApiFunction('hello', { kind: 'function', options: {}, handler: 'nope' })).toThrow('The function "hello" has no handler')
    for (const name of ['', '-x', 'a.b', 'a/b', 'ünï']) expect(() => toApiFunction(name, handler)).toThrow('is not a URL segment')
    expect(toApiFunction('send_invoice-2', handler)).toMatchObject({ handler })
  })
})

describe('defineFunction with a body schema', () => {
  const Input = z.object({ id: z.number().int(), status: z.enum(['open', 'done']), note: z.string().optional() })
  const context = { name: 'update-task' } as FunctionContext
  const post = (body: string) => new Request('http://localhost/', { method: 'POST', body })
  const handlerOf = (fn: ReturnType<typeof defineFunction>) => fn.handler as FunctionHandler
  const slugOf = (answer: unknown) => Promise.resolve(answer).then(() => undefined, (error: unknown) => (error instanceof HttpProblem ? error.slug : error))

  it('hands the handler the parsed body, typed by the schema, and leaves the request body unread', async () => {
    const seen = vi.fn()
    const fn = defineFunction({ body: Input }, async (request, { body }) => {
      expectTypeOf(body).toEqualTypeOf<{ id: number; status: 'open' | 'done'; note?: string | undefined }>()
      seen(body, await request.text())
      return new Response('updated')
    })
    expect(fn.options).toEqual({})
    const response = await handlerOf(fn)(post('{"id":7,"status":"open","extra":1}'), context)
    expect(await response.text()).toBe('updated')
    expect(seen).toHaveBeenCalledWith({ id: 7, status: 'open' }, '{"id":7,"status":"open","extra":1}')
  })

  it('types the body of a public function too, and keeps its other options', () => {
    const fn = defineFunction({ public: true, body: Input }, (_request, { body, name }) => {
      expectTypeOf(body.status).toEqualTypeOf<'open' | 'done'>()
      expectTypeOf(name).toEqualTypeOf<string>()
      return new Response()
    })
    expect(fn.options).toEqual({ public: true })
  })

  it('answers a body the schema refuses as invalid-body and malformed JSON as malformed-json, without running the handler', async () => {
    const seen = vi.fn(() => new Response())
    const fn = defineFunction({ roles: ['admin'], body: Input }, seen)
    expect(await slugOf(handlerOf(fn)(post('{"id":"7","status":"open"}'), context))).toBe('invalid-body')
    expect(await slugOf(handlerOf(fn)(post('{nope'), context))).toBe('malformed-json')
    expect(seen).not.toHaveBeenCalled()
  })

  it('takes no app with a body schema', () => {
    // @ts-expect-error a body schema needs a (request, context) handler
    expect(() => defineFunction({ body: Input }, new Hono())).toThrow('A function with a body schema takes a (request, context) handler')
  })
})

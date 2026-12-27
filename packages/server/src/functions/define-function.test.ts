import { Hono } from 'hono'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { z } from 'zod'
import { HttpProblem } from '../problem'
import { defineFunction, toApiFunction, type FunctionContext, type FunctionHandler } from './define-function'

const handler = () => new Response('hi')

describe('toApiFunction', () => {
  it('types the action hints even when a list omits update and delete permissions', () => {
    type Page = Awaited<ReturnType<FunctionContext['records']['list']>>
    expectTypeOf<Page['items'][number]['permissions']>().toEqualTypeOf<{ update?: boolean; delete?: boolean; actions?: string[] } | undefined>()
  })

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
    expect(() => defineFunction({ body: Input }, new Hono())).toThrow('A function with a query or body schema takes a (request, context) handler')
  })
})

describe('defineFunction with a query schema', () => {
  const Query = z.object({ page: z.coerce.number().int().positive(), tag: z.array(z.string()).optional() })
  const Input = z.object({ note: z.string() })
  const context = { name: 'list-tasks' } as FunctionContext
  const handlerOf = (fn: ReturnType<typeof defineFunction>) => fn.handler as FunctionHandler
  const problemOf = (answer: unknown) => Promise.resolve(answer).then(() => undefined, (error: unknown) => (error instanceof HttpProblem ? { status: error.status, slug: error.slug, ...error.extras } : error))

  it('hands the handler the parsed query, typed by the schema, and no body', async () => {
    const seen = vi.fn()
    const fn = defineFunction({ query: Query }, (_request, context) => {
      expectTypeOf(context.query).toEqualTypeOf<{ page: number; tag?: string[] | undefined }>()
      expectTypeOf(context).not.toHaveProperty('body')
      seen(context)
      return new Response()
    })
    expect(fn.options).toEqual({})
    await handlerOf(fn)(new Request('http://localhost/?page=2&tag=a&tag=b&extra=1'), context)
    expect(seen).toHaveBeenCalledWith({ name: 'list-tasks', query: { page: 2, tag: ['a', 'b'] } })
  })

  it('types the query of a public function too, beside its body', async () => {
    const seen = vi.fn()
    const fn = defineFunction({ public: true, query: Query, body: Input }, (_request, { query, body }) => {
      expectTypeOf(query.page).toEqualTypeOf<number>()
      expectTypeOf(body).toEqualTypeOf<{ note: string }>()
      seen(query, body)
      return new Response()
    })
    expect(fn.options).toEqual({ public: true })
    await handlerOf(fn)(new Request('http://localhost/?page=2', { method: 'POST', body: '{"note":"hi"}' }), context)
    expect(seen).toHaveBeenCalledWith({ page: 2 }, { note: 'hi' })
  })

  it('answers a query the schema refuses as invalid-query, without running the handler', async () => {
    const seen = vi.fn(() => new Response())
    const fn = defineFunction({ roles: ['admin'], query: Query }, seen)
    expect(await problemOf(handlerOf(fn)(new Request('http://localhost/?page=0'), context))).toEqual({
      status: 400,
      slug: 'invalid-query',
      errors: [{ field: 'page', message: expect.any(String) }],
    })
    expect(seen).not.toHaveBeenCalled()
  })

  it('takes no app with a query schema', () => {
    // @ts-expect-error a query schema needs a (request, context) handler
    expect(() => defineFunction({ query: Query }, new Hono())).toThrow('A function with a query or body schema takes a (request, context) handler')
  })

  it('takes schemas with asynchronous checks, refusing as for any other', async () => {
    const seen = vi.fn()
    const Later = z.object({ note: z.string().refine(async (note) => note !== 'taken') })
    const fn = defineFunction({ query: Later, body: Later }, (_request, { query, body }) => {
      seen(query, body)
      return new Response()
    })
    const call = (query: string, body: string) => handlerOf(fn)(new Request(`http://localhost/?note=${query}`, { method: 'POST', body: JSON.stringify({ note: body }) }), context)
    await call('a', 'b')
    expect(seen).toHaveBeenCalledExactlyOnceWith({ note: 'a' }, { note: 'b' })
    expect(await problemOf(call('taken', 'b'))).toMatchObject({ slug: 'invalid-query' })
    expect(await problemOf(call('a', 'taken'))).toMatchObject({ slug: 'invalid-body' })
    expect(seen).toHaveBeenCalledOnce()
  })

  it('types a value only when its schema is sure to be there', () => {
    const maybe = undefined as typeof Input | undefined
    // @ts-expect-error the schema may be missing, and the body with it
    defineFunction({ body: maybe }, (_request, { body }) => Response.json(body.note))
    // @ts-expect-error the schema may be missing, and the query with it
    defineFunction({ public: true, query: maybe }, (_request, { query }) => Response.json(query.note))
    // @ts-expect-error no schema gives this handler its body
    defineFunction({}, (_request, context: FunctionContext & { body: { note: string } }) => Response.json(context.body.note))
  })

  it('gives a handler without schemas neither, and refuses an unknown option', () => {
    defineFunction({ roles: ['admin'] }, (_request, context) => {
      expectTypeOf(context).not.toHaveProperty('query')
      expectTypeOf(context).not.toHaveProperty('body')
      return new Response()
    })
    // @ts-expect-error there is no such option
    defineFunction({ rolls: ['admin'], query: Query }, () => new Response())
  })
})

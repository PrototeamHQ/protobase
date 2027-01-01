import { f, resource } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { Entry } from '../registry'
import { checkFunctionPicks, checkInputPicks } from './input-picks'
import { defineFunction } from './define-function'
import { invokeFunction } from './invoke-function'

const rooms = resource('rooms').table('rooms').fields({ id: f.integer() }).primaryKey((r) => r.id).actionCapabilities({ book: 'Book' }).toModel()
const seats = resource('seats').table('seats').fields({ room_id: f.integer(), nr: f.integer() }).primaryKey((r) => [r.room_id, r.nr]).toModel()
const find = (name: string) => ({ rooms, seats } as Record<string, unknown>)[name] && ({ model: { rooms, seats }[name as 'rooms'] } as Entry)
const body = z.object({ room: z.number() })
const handler = () => new Response()
const book = { resource: 'rooms', can: 'book' }

describe('the picks of a function', () => {
  it('name a field of its body schema, records with one key and an action of theirs, and need a caller with roles', () => {
    const check = (picks: { resource: string; can: string }, options = {}) => () => checkFunctionPicks('book', defineFunction({ ...options, body, picks: { room: picks } }, handler).options, find as never)
    expect(check(book)).not.toThrow()
    expect(check({ resource: 'rooms', can: 'paint' })).toThrow('The function "book" has picks for "room", but "paint" is nothing a role can be allowed on rooms')
    expect(check({ resource: 'halls', can: 'update' })).toThrow('the app has no resource "halls"')
    expect(check({ resource: 'seats', can: 'update' })).toThrow('has a key of several fields')
    expect(check(book, { supabase: true })).toThrow('it can be neither public nor supabase')
    expect(() => defineFunction({ picks: { room: book } } as never, handler)).toThrow('Picked records need a query or body schema')
    // @ts-expect-error a field neither the query nor the body has would never be checked
    defineFunction({ body, picks: { rooom: book } }, handler)
    // @ts-expect-error the same with a query alone
    defineFunction({ query: body, picks: { rooom: book } }, handler)
    expect(() => defineFunction({ query: body, picks: { room: book } }, handler)).not.toThrow()
  })

  it('leave the body checked when they are undefined', async () => {
    expect(() => defineFunction({ picks: undefined }, handler)).not.toThrow()
    const fn = defineFunction({ body, picks: undefined }, handler)
    const call = (room: unknown) => invokeFunction('book', fn, new Request('http://localhost/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room }) }), { session: { user: { id: 'u', roles: [] } } } as never)
    expect((await call(1)).status).toBe(200)
    await expect(call('one')).rejects.toMatchObject({ status: 400 })
  })

  it('check the fields of the query and the body that have them, and no field whose picks are undefined', async () => {
    const session = { user: { id: 'u', roles: [] } } as never
    const access = { notOffered: async (_session: unknown, _picks: unknown, keys: readonly unknown[]) => keys.filter((key) => key !== 1) } as never
    const both = z.object({ room: z.number(), other: z.number().optional() })
    const fn = defineFunction({ query: both, body: both, picks: { room: book, other: undefined } }, handler)
    expect(() => checkFunctionPicks('book', fn.options, find as never)).not.toThrow()
    const check = (query: object, inBody: object) => checkInputPicks(access, session, { room: book, other: undefined }, { query, body: inBody })
    await expect(check({ room: 1, other: 2 }, { room: 1, other: 2 })).resolves.toBeUndefined()
    await expect(check({ room: 2 }, { room: 1 })).rejects.toMatchObject({ status: 400, slug: 'invalid-query' })
    await expect(check({ room: 1 }, { room: 2 })).rejects.toMatchObject({ status: 400, slug: 'invalid-body' })
  })

  it('refuse a call that has no resources to check them against', async () => {
    await expect(checkInputPicks(undefined, { user: { id: 'u', roles: [] } } as never, { room: book }, { body: { room: 1 } })).rejects.toThrow("checked against the app's resources")
  })
})

import { f, resource } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { Entry } from '../registry'
import { checkBodyPicks, checkFunctionPicks } from './body-picks'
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
    expect(() => defineFunction({ picks: { room: book } } as never, handler)).toThrow('Picked records need a body schema')
    // @ts-expect-error a field the body does not have would never be checked
    defineFunction({ body, picks: { rooom: book } }, handler)
  })

  it('leave the body checked when they are undefined', async () => {
    const fn = defineFunction({ body, picks: undefined }, handler)
    const call = (room: unknown) => invokeFunction('book', fn, new Request('http://localhost/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room }) }), { session: { user: { id: 'u', roles: [] } } } as never)
    expect((await call(1)).status).toBe(200)
    await expect(call('one')).rejects.toMatchObject({ status: 400 })
  })

  it('refuse a call that has no resources to check them against', async () => {
    await expect(checkBodyPicks(undefined, { user: { id: 'u', roles: [] } } as never, { room: book }, { room: 1 })).rejects.toThrow("checked against the app's resources")
  })
})

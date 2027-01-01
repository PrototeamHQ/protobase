import { f, resource } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { checkRelationPicks } from './picks'

const rooms = resource('rooms').table('rooms').fields({ id: f.integer() }).primaryKey((r) => r.id).actionCapabilities({ book: 'Book' }).toModel()
const bookings = (can: string, target = 'rooms') =>
  resource('bookings').table('bookings').fields({ id: f.integer(), room_id: f.relation(target).picks({ can }).optional() }).primaryKey((r) => r.id).toModel()

describe('checkRelationPicks', () => {
  it('takes an action of the resource picked from, kept through the modifiers after it', () => {
    expect(bookings('book').fields.room_id!.relation).toEqual({ resource: 'rooms', columns: ['room_id'], picks: { can: 'book' } })
    for (const can of ['book', 'update', 'delete']) expect(() => checkRelationPicks([rooms, bookings(can)])).not.toThrow()
  })

  it('stops the app at anything else', () => {
    expect(() => checkRelationPicks([rooms, bookings('read')])).toThrow('The field "room_id" of "bookings" has .picks(), but "read" is nothing a role can be allowed on rooms')
    expect(() => checkRelationPicks([rooms, bookings('book', 'halls')])).toThrow('the app has no resource "halls"')
  })

  it('stops the app at another field that writes the column and takes any record', () => {
    const room = () => f.relation('rooms').picks({ can: 'book' }).column('room_id')
    const over = (name: string, fields: object) => resource(name).table('bookings').fields({ id: f.integer(), ...fields }).primaryKey((r) => r.id).toModel()
    const problem = '.picks(), but "room_id" of'
    expect(() => checkRelationPicks([rooms, over('bookings', { room: room(), room_id: f.integer() })])).toThrow(`The field "room" of "bookings" has ${problem} "bookings" writes its column too`)
    expect(() => checkRelationPicks([rooms, over('bookings', { room: room() }), over('desks', { room_id: f.relation('rooms') })])).toThrow(`${problem} "desks" writes its column too`)
    expect(() => checkRelationPicks([rooms, over('bookings', { room: room(), room_id: f.integer().readOnly() }), over('desks', { room_id: room() })])).not.toThrow()
  })
})

import { f, resource } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { guardedTable } from './encrypted-columns'
import { refusePickedWrite } from './picked-columns'

const bookings = resource('bookings').table('bookings').fields({ id: f.integer(), room: f.relation('rooms').picks({ can: 'update' }).column('room_id'), note: f.text() }).primaryKey((r) => r.id).toModel()
// Over the same table, without the relation's .picks()
const notes = resource('notes').table('bookings').fields({ id: f.integer(), note: f.text() }).primaryKey((r) => r.id).toModel()

describe('refusePickedWrite', () => {
  it('refuses the column of a relation with .picks(), through any resource over the table, and no other column', () => {
    const table = guardedTable(notes, [bookings, notes])
    expect(() => refusePickedWrite(table, ['note', 'room_id'])).toThrow("Column 'room_id' of 'bookings' takes only the records the caller may pick")
    expect(() => refusePickedWrite(table, ['id', 'note'])).not.toThrow()
  })

  it('refuses the columns a relation stores its key in, also when they are not its own', () => {
    const room = bookings.fields.room!
    const visits = { ...bookings, fields: { ...bookings.fields, room: { ...room, relation: { ...room.relation!, columns: ['room_fk'] } } } }
    expect(() => refusePickedWrite(guardedTable(visits, [visits]), ['room_fk'])).toThrow("Column 'room_fk' of 'bookings'")
  })
})

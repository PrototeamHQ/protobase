import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import type { RequestAccess } from '../request-access'
import { recordLabel } from './record-label'

const tickets = resource('tickets').table('tickets').fields({ id: f.integer(), subject: f.text() }).primaryKey((r) => r.id)
const views = [view<typeof tickets>('tickets').names({ singular: 'Ticket', plural: 'Tickets' }).title((r) => r.subject).toModel()]
const reading = (...names: string[]) => {
  const model = tickets.toModel()
  return { entry: { name: 'tickets' }, model: { ...model, fields: Object.fromEntries(Object.entries(model.fields).filter(([name]) => names.includes(name))) } } as unknown as RequestAccess
}

describe('recordLabel', () => {
  it('names a record by its title only to who may read that field, else by its key', () => {
    const record = { id: 7, subject: 'Printer on fire' }
    expect(recordLabel(reading('id', 'subject'), views, [7], record)).toBe('Ticket: Printer on fire')
    expect(recordLabel(reading('id'), views, [7], record)).toBe('Ticket 7')
    expect(recordLabel(reading('id'), [], [7], record)).toBe('tickets 7')
    expect(recordLabel(reading('id', 'subject'), views, [7], { id: 7, subject: '' })).toBe('Ticket 7')
  })
})

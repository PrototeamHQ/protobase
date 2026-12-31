import { describe, expect, it } from 'vitest'
import { companies, contacts } from './config/contacts'

// The documentation shows these files; this keeps what it says about them true.

describe('the contacts of the CRM', () => {
  it('are filled by the map, and keep their history', () => {
    expect(contacts.toModel()).toMatchObject({ history: true, sync: { source: 'crm', label: 'CRM', key: 'external_id', fields: ['name', 'email', 'language', 'company_id'] } })
    expect(companies.toModel().sync).toEqual({ source: 'crm', label: 'CRM', key: 'external_id', fields: ['name'], pushed: [], creates: false })
  })

  it('are sent back but for what is only read, and made there too', () => {
    expect(contacts.toModel().sync).toMatchObject({ pushed: ['name', 'email', 'company_id'], creates: true })
    const { push, byKeys } = contacts.syncDefinition()!
    expect(push!.update({ key: '7', body: { emails: { primary: 'ada@example.com' } } })).toEqual({ method: 'PATCH', path: 'contacts/7', body: { emails: { primary: 'ada@example.com' } } })
    expect(push!.create!.request({ id: 'one-id', body: { name: 'Ada' } }).headers).toEqual({ 'idempotency-key': 'one-id' })
    expect(byKeys!(['7', '8'])).toEqual({ ids: '7,8', limit: 2 })
  })

  it('are asked for by a time and an id, from the last row of the page before', () => {
    const { changed, everything } = contacts.syncDefinition()!
    const since = new Date('2026-01-02T03:04:05Z')
    expect(changed({ since, skip: 0 })).toEqual({ sort: 'updated_at', updated_since: since, limit: 100 })
    expect(everything({ since, skip: 0, last: { id: '7', created_at: '2026-01-01' } })).toEqual({ sort: '-created_at', limit: 100, after_time: '2026-01-01', after_id: '7' })
  })
})

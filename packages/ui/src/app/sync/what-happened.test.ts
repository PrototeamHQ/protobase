import { afterEach, describe, expect, it } from 'vitest'
import type { SyncItem } from '@protobase/client'
import { setAppLocale } from '../../locale/active-locale'
import { unsentText, whatHappened, type Told } from './what-happened'

const item = (values: Partial<SyncItem>): SyncItem => ({
  field: 'score', state: 'failed', refusal: 'invalid', reason: null, ignored: false, old_value: 42, new_value: 500, source_value: 42,
  changed_by: { id: 'u1', name: 'Ada' }, changed_at: '2026-01-02T10:00:00.000Z', source_by: null, source_at: null, ...values,
})
const told: Told = { source: 'CRM', you: true, show: (value) => (value === null ? '' : String(value)) }
const says = (values: Partial<SyncItem>, more: Partial<Told> = {}) => whatHappened(item(values), { ...told, ...more })

afterEach(() => setAppLocale(undefined))

describe('whatHappened', () => {
  it('says why a value was rejected, without repeating the value or a status', () => {
    const text = says({ reason: 'Score must be between 0 and 100' })
    expect(text).toBe('CRM rejected the value saved earlier: Score must be between 0 and 100.')
    expect(text).not.toMatch(/500|42/)
    expect(says({ reason: 'Too high!' })).toBe('CRM rejected the value saved earlier: Too high!')
    expect(says({})).toBe('CRM rejected the value saved earlier, and gave no reason.')
  })

  it('says whom the system does not let change the field', () => {
    expect(says({ refusal: 'forbidden', reason: 'Only managers may.' })).toBe('CRM does not let you change this field: Only managers may.')
    expect(says({ refusal: 'forbidden', reason: 'Only managers may.' }, { you: false })).toBe('CRM does not let Ada change this field: Only managers may.')
    expect(says({ refusal: 'forbidden' })).toBe('CRM does not let you change this field.')
  })

  it('says that the record is gone, or that it fails each time', () => {
    expect(says({ refusal: 'gone', reason: 'DELETE 404' })).toBe('CRM no longer has this record, so the value saved earlier is not there.')
    expect(says({ refusal: 'failing', reason: 'PATCH 500' })).toBe('CRM gave an error each time the value saved earlier was sent.')
  })

  it('says who changed the field there, before or after it was saved here, without either value', () => {
    const there = { state: 'conflict', refusal: null, source_value: 71, source_by: 'Ben' } as const
    expect(says({ ...there, source_at: '2026-01-02T10:05:00.000Z' })).toBe('Ben changed this in CRM after you saved yours.')
    expect(says({ ...there, source_at: '2026-01-02T09:00:00.000Z' })).toBe('Ben had already changed this in CRM when you saved yours.')
    expect(says({ ...there, source_at: '2026-01-02T10:05:00.000Z', source_by: null }, { you: false })).toBe('Someone changed this in CRM after Ada saved it here.')
    expect(says(there)).toBe('Ben also changed this in CRM.')
    expect(says({ ...there, source_value: null, source_at: '2026-01-02T10:05:00.000Z' })).toBe('Ben cleared this in CRM after you saved yours.')
  })

  it('says that a change is on its way, or waits for the connection', () => {
    expect(says({ state: 'waiting', refusal: null })).toBe('Saved here, and on its way to CRM.')
    expect(says({ state: 'waiting', refusal: null }, { held: true })).toBe('Saved here. The connection with CRM is not working right now, so this is sent once it works again.')
  })

  it('says it in Dutch', () => {
    setAppLocale('nl')
    expect(says({ refusal: 'forbidden', reason: 'Alleen managers' })).toBe('CRM laat jou dit veld niet wijzigen: Alleen managers.')
    expect(says({ state: 'conflict', refusal: null, source_value: 71, source_by: 'Ben', source_at: '2026-01-02T10:05:00.000Z' })).toBe('Ben wijzigde dit in CRM nadat jij het hier bewaarde.')
  })
})

describe('unsentText', () => {
  const conflict = item({ state: 'conflict', refusal: null })
  it('says what waits on the record, and what Save does', () => {
    expect(unsentText([item({})], 'CRM')).toBe('CRM did not accept a change you saved earlier. The sign next to the field says why. Save sends it again.')
    expect(unsentText([conflict, conflict], 'CRM')).toBe('2 fields you changed were also changed in CRM. The sign next to each says what happened and shows either value. Save keeps the ones in the form.')
    expect(unsentText([conflict, item({})], 'CRM')).toBe('2 changes you saved earlier are not in CRM. The sign next to each field says what happened. Save sends the values in the form.')
  })
})

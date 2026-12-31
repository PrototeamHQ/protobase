import { Users } from 'lucide-react'
import { afterEach, describe, expect, it } from 'vitest'
import type { StoppedSync } from '@protobase/client'
import type { MetaData } from '../../data/meta-data'
import { setAppLocale } from '../../locale/active-locale'
import { markStopped, stoppedText } from './stopped-text'

const resources = { contacts: { name: 'contacts', sync: { source: 'crm', label: 'CRM', key: 'external_id', fields: ['phone'], pushed: [] } }, orders: { name: 'orders', sync: { source: 'crm', label: 'CRM', key: 'external_id', fields: ['total'], pushed: ['total'] } } } as unknown as MetaData['resources']
const stopped = (cause: StoppedSync['cause']): StoppedSync => ({ resource: 'contacts', source: 'crm', since: '2026-12-31T12:00:00Z', cause })

afterEach(() => setAppLocale(undefined))

describe('stoppedText', () => {
  it.each([
    ['credentials', "because CRM no longer accepts this app's sign-in."],
    ['rights', 'because CRM no longer lets this app read its records.'],
    ['silent', 'because CRM does not answer.'],
    ['error', 'because CRM answers with an error.'],
    ['other', 'because this app could not read its answer.'],
  ] as const)('says why the connection stopped working (%s)', (cause, why) => {
    expect(stoppedText(stopped(cause), resources)).toMatch(/^The connection with CRM stopped working on .*2026/)
    expect(stoppedText(stopped(cause), resources)).toContain(`${why} Changes made in CRM do not show here until it works again.`)
  })

  it('says that changes made here are kept, of a resource that sends them', () => {
    expect(stoppedText({ ...stopped('silent'), resource: 'orders' }, resources)).toContain('do not show here until it works again, and those made here are kept and sent then.')
  })

  it('says that nothing was deleted when far fewer records are listed, and not that the connection is gone', () => {
    expect(stoppedText(stopped('fewer'), resources)).toMatch(/CRM suddenly listed far fewer records than there are here, so none was deleted here\./)
  })

  it('is in the language of the app', () => {
    setAppLocale('nl')
    expect(stoppedText(stopped('silent'), resources)).toContain('omdat CRM niet antwoordt.')
  })
})

describe('markStopped', () => {
  const items = [{ id: 'contacts', label: 'Contacts', icon: Users }, { id: 'orders', label: 'Orders', icon: Users }]

  it('marks the entries of the resources whose sync stopped, and no other', () => {
    const [group] = markStopped([{ label: '', items }], [stopped('silent')], resources)
    expect(group!.items.map((item) => item.problem)).toEqual([stoppedText(stopped('silent'), resources), undefined])
  })

  it('leaves the groups as they are while none stopped', () => {
    const groups = [{ label: '', items }]
    expect(markStopped(groups, [], resources)).toBe(groups)
  })
})

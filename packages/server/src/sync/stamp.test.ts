import { describe, expect, it } from 'vitest'
import type { SyncRule, SyncSource } from '@protobase/schema'
import { checkStamp, stampOf } from './stamp'
import type { Synced } from './synced'

const synced = (stamp?: SyncSource['stamp'], map: Record<string, SyncRule> = {}) => ({ name: 'contacts', sync: { source: { name: 'crm', ...(stamp && { stamp }) }, map } }) as unknown as Synced
const nested = ({ url }: { url: string }) => ({ custom: { modified_in: { link: url } } })

describe('stampOf', () => {
  it('links to the change of the record, where the source keeps such links', () => {
    expect(stampOf(synced(nested), 'https://app.test', '7', '812')).toEqual({ custom: { modified_in: { link: 'https://app.test/contacts/7?change=812' } } })
  })

  it('adds nothing for a source without one', () => {
    expect(stampOf(synced(), undefined, '7', '812')).toEqual({})
  })
})

describe('checkStamp', () => {
  it('needs the address of the app, but only with a stamp', () => {
    expect(() => checkStamp(synced(nested), undefined)).toThrow('set PROTOBASE_URL')
    expect(() => checkStamp(synced(), undefined)).not.toThrow()
  })

  it('refuses a map that reads what the stamp writes, or something in it or around it', () => {
    for (const from of ['custom', 'custom.modified_in', 'custom.modified_in.link', 'custom.modified_in.link.text']) {
      expect(() => checkStamp(synced(nested, { note: { from } }), 'https://app.test'), from).toThrow(`"note" is read from "${from}", which the stamp of "crm" writes`)
    }
  })

  it('allows the fields beside it', () => {
    expect(() => checkStamp(synced(nested, { note: 'custom.note', other: 'custom.modified_in_total', name: (row) => row.name }), 'https://app.test')).not.toThrow()
  })
})

import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { sharedTableIssues } from './shared-table-issues'

const on = (name: string, table: string) => resource(name).table(table).fields({ id: f.integer() }).primaryKey((r) => r.id).toModel()

describe('sharedTableIssues', () => {
  it('warns once per table of the resources that share it, saying what to do instead', () => {
    const models = [on('billing_profiles', 'billing.profiles'), on('invoices', 'billing.invoices'), on('billing_details', 'billing.profiles'), on('all_billing_profiles', 'billing.profiles')]
    expect(sharedTableIssues(models)).toEqual([
      {
        severity: 'warning',
        resource: 'billing_profiles, billing_details, all_billing_profiles',
        message: '3 resources on the table billing.profiles, so the filters, actions and links of one do not apply to the records of another',
        suggestion: 'keep one resource and show each subset as a filtered view of it: https://docs.protobase.net/reference/ui-config/#a-subset-of-a-resource-is-a-filtered-view',
      },
    ])
  })

  it('warns for each shared table', () => {
    const models = [on('calls', 'calls'), on('my_calls', 'calls'), on('notes', 'notes'), on('my_notes', 'notes')]
    expect(sharedTableIssues(models).map((issue) => issue.resource)).toEqual(['calls, my_calls', 'notes, my_notes'])
  })

  it('takes a table without a schema as one in public', () => {
    expect(sharedTableIssues([on('calls', 'calls'), on('my_calls', 'public.calls')])).toHaveLength(1)
  })

  it('passes tables of one name in different schemas', () => {
    expect(sharedTableIssues([on('calls', 'calls'), on('old_calls', 'archive.calls')])).toEqual([])
  })
})

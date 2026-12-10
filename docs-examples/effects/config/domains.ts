import { effect, f, resource, type Effect } from '@protobase/schema'
import { dns, type DnsRecord } from '../dns'

// Points each active domain's name at its target. Typed `Effect`, as the domains resource below holds it.
export const domainDns: Effect = effect<typeof domains>({
  name: 'domain_dns',
  on: ['name', 'target'],
  when: 'active = true',
  async run(changes) {
    // One call for the whole batch: the records each domain had go, and the new ones come.
    const deletes = changes.flatMap(({ value }) => ((value as DnsRecord[] | null) ?? []).map((record) => record.id))
    const posts = changes.flatMap(({ after }) => (after ? [{ type: 'CNAME' as const, name: after.name, content: after.target }] : []))
    const made = await dns.batch({ deletes, posts })
    // The new records come back in the order of the posts: one for each domain that still has one.
    let next = 0
    return changes.map(({ after }) => ({ ok: true, value: after ? [made[next++]] : null }))
  },
})

export const domains = resource('domains')
  .table('domains')
  .fields({
    id: f.integer().readOnly(),
    name: f.text(),
    target: f.text(),
    active: f.boolean(),
    // The DNS records the effect made, which Protobase writes back after each run.
    dns_records: f.json().optional().readOnly().effect(domainDns),
  })
  .primaryKey((r) => r.id)

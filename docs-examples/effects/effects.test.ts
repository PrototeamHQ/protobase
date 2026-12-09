import { afterEach, describe, expect, it, vi } from 'vitest'
import { domainDns, domains } from './config/domains'
import { dns } from './dns'

// The documentation shows these files; this keeps what it says about them true.

const context = { db: undefined as never, signal: new AbortController().signal }

afterEach(() => vi.restoreAllMocks())

describe('the DNS effect of domains', () => {
  it('is on the field that holds the records it made', () => {
    expect(domains.toModel().effects).toEqual([{ name: 'domain_dns', field: 'dns_records', on: ['name', 'target'], when: 'active = true' }])
  })

  it('replaces the records of a batch of domains in one call, and gives each domain its new ones', async () => {
    const batch = vi.spyOn(dns, 'batch').mockResolvedValue([{ id: 'r-3', type: 'CNAME', name: 'shop.test', content: 'eu.test' }])
    const shop = { id: 1, name: 'shop.test', target: 'eu.test', active: true, dns_records: null }
    const old = [{ id: 'r-1', type: 'CNAME', name: 'blog.test', content: 'eu.test' }]
    const results = await domainDns.run([{ key: '1', before: null, after: shop, value: null }, { key: '2', before: { ...shop, id: 2, name: 'blog.test' }, after: null, value: old }], context)
    expect(batch.mock.calls).toEqual([[{ deletes: ['r-1'], posts: [{ type: 'CNAME', name: 'shop.test', content: 'eu.test' }] }]])
    expect(results).toEqual([{ ok: true, value: [{ id: 'r-3', type: 'CNAME', name: 'shop.test', content: 'eu.test' }] }, { ok: true, value: null }])
  })
})

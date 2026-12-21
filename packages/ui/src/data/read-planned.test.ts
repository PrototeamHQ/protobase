import { describe, expect, it } from 'vitest'
import { createClient } from '@protobase/client'
import { readPlanned } from './read-planned'

const listed = () => {
  const urls: URL[] = []
  const fetch = async (input: RequestInfo | URL) => {
    urls.push(new URL(String(input), 'http://x'))
    return new Response(JSON.stringify({ items: [{ id: 1 }], next_page_token: '', total_size_estimate: 1 }), { headers: { 'content-type': 'application/json' } })
  }
  return { urls, client: createClient({ fetch: fetch as typeof globalThis.fetch }) }
}

describe('readPlanned', () => {
  it('asks for no ETag for a read without one, so the server reads only its fields', async () => {
    const { urls, client } = listed()
    await readPlanned(client, { block: '/children/0', kind: 'list', resource: 'workers', fields: ['id', 'name'], etag: false })
    await readPlanned(client, { block: '/children/1', kind: 'count', resource: 'tasks', fields: ['id'], etag: false })
    expect(urls.map((url) => url.searchParams.get('etag'))).toEqual(['false', 'false'])
  })

  it('keeps the ETags of a read that asks for them', async () => {
    const { urls, client } = listed()
    await readPlanned(client, { block: '/children/0', kind: 'list', resource: 'workers', fields: ['id', 'name'], etag: true })
    expect(urls[0]!.searchParams.has('etag')).toBe(false)
  })

  it('reads every page of a read of all, one after another by token, each of its page size', async () => {
    const tokens: Array<string | null> = []
    const fetch = async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://x')
      tokens.push(url.searchParams.get('page_token'))
      const next = { '': 'b', b: 'c', c: '' }[url.searchParams.get('page_token') ?? '']!
      const body = { items: [{ id: tokens.length }], next_page_token: next, total_size_estimate: 3, labels: { plan: { [tokens.length]: `Plan ${tokens.length}` } } }
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    }
    const client = createClient({ fetch: fetch as typeof globalThis.fetch })
    const page = await readPlanned(client, { block: '/children/0', part: 'tasks', kind: 'list', resource: 'tasks', pageSize: 500, all: true, etag: false }, { labels: { plan: 'name' } })
    expect(tokens).toEqual([null, 'b', 'c'])
    expect(page).toEqual({ rows: [{ id: 1 }, { id: 2 }, { id: 3 }], labels: { plan: { 1: 'Plan 1', 2: 'Plan 2', 3: 'Plan 3' } } })
  })

  it('reads only the first page of any other read', async () => {
    const { urls, client } = listed()
    await readPlanned(client, { block: '/children/0', kind: 'list', resource: 'workers', pageSize: 10, etag: false })
    expect(urls).toHaveLength(1)
  })
})

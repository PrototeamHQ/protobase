import { describe, expect, it } from 'vitest'
import { f, resource, where } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { createClient, type InvokeOptions } from './client'
import { fileUrl } from './file-urls'
import { ApiError, PreconditionFailedError } from './problem'

type Call = { url: string; init: RequestInit }

const fakeFetch = (respond: (call: Call) => Response) => {
  const calls: Call[] = []
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init }
    calls.push(call)
    return respond(call)
  }
  return { calls, fetch: fetch as typeof globalThis.fetch }
}

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { ...init, headers: { 'content-type': 'application/json', ...init.headers } })

const problem = (body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status: Number(body.status), headers: { 'content-type': 'application/problem+json' } })

const orders = resource('orders')
  .table('sales.orders')
  .fields({ id: f.uuid().readOnly(), status: f.enum(['draft', 'shipped']), total: f.decimal({ precision: 10, scale: 2 }) })
  .primaryKey((r) => r.id)

const lines = resource('lines')
  .table('sales.lines')
  .fields({ orderId: f.text(), position: f.integer() })
  .primaryKey((r) => [r.orderId, r.position])

describe('list', () => {
  it('builds the query string', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [], next_page_token: '', total_size_estimate: 0 }))
    await createClient({ fetch }).list('orders', { filter: 'status = "draft"', orderBy: 'createdAt desc', pageSize: 25, pageToken: 'abc', fields: ['id', 'status'], count: 'exact', limitPer: { field: 'customerId', count: 3 }, etag: false })
    const url = new URL(calls[0]!.url, 'http://x')
    expect(url.pathname).toBe('/api/v1/orders')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      filter: 'status = "draft"',
      order_by: 'createdAt desc',
      page_size: '25',
      page_token: 'abc',
      fields: 'id,status',
      count: 'exact',
      limit_per: 'customerId:3',
      etag: 'false',
    })
  })

  it('prints where-builder filters as AIP-160', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [], next_page_token: '', total_size_estimate: 0 }))
    await createClient({ fetch }).list(orders, { filter: where.and(where.eq('status', 'draft'), where.gt('total', '10')) })
    const filter = new URL(calls[0]!.url, 'http://x').searchParams.get('filter')
    expect(filter).toBe('status = "draft" AND total > "10"')
  })

  it('omits empty parameters and maps the page to camelCase', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [{ id: 'a' }], next_page_token: 'next', total_size_estimate: 12, total_size: 11 }, { headers: { 'x-protobase-warning': 'scan' } }))
    const page = await createClient({ fetch }).list('orders', { filter: '', pageToken: '' })
    expect(calls[0]!.url).toBe('/api/v1/orders')
    expect(page).toEqual({ items: [{ id: 'a' }], nextPageToken: 'next', totalSizeEstimate: 12, totalSize: 11, warning: 'scan' })
  })

  it('searches with a JSON body', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [], next_page_token: '', total_size_estimate: 0 }))
    await createClient({ fetch }).search('orders', { filter: 'a = 1', fields: ['id'] })
    expect(calls[0]!.url).toBe('/api/v1/orders:search')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ filter: 'a = 1', fields: ['id'] })
  })

  it('sends a list too long for a URL as a search, and one that fits by GET', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [{ id: 'a' }], next_page_token: '', total_size_estimate: 1 }))
    const client = createClient({ fetch })
    const filter = (length: number) => `id = "${'a'.repeat(length)}"`
    const long = await client.list('orders', { filter: filter(4_000), fields: ['id'], labels: { place_id: 'name' } })
    await client.list('orders', { filter: filter(3_900) })
    expect(calls[0]!.url).toBe('/api/v1/orders:search')
    expect(calls[0]!.init.method).toBe('POST')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ filter: filter(4_000), fields: ['id'], labels: ['place_id.name'] })
    expect(long.items).toEqual([{ id: 'a' }])
    expect(calls[1]!.init.method ?? 'GET').toBe('GET')
    expect(new URL(calls[1]!.url, 'http://x').pathname).toBe('/api/v1/orders')
  })

  it('asks for the names of related records and reads them with the page', async () => {
    const labels = { place_id: { '12': 'Amsterdam' }, agency_id: {} }
    const { calls, fetch } = fakeFetch(() => json({ items: [{ id: 'a', place_id: '12' }], next_page_token: '', total_size_estimate: 1, labels }))
    const client = createClient({ fetch })
    const page = await client.list('listings', { labels: { place_id: 'name', agency_id: 'name' } })
    expect(new URL(calls[0]!.url, 'http://x').searchParams.get('labels')).toBe('place_id.name,agency_id.name')
    expect(page.labels).toEqual(labels)
    await client.search('listings', { labels: { place_id: 'name' } })
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ labels: ['place_id.name'] })
    await client.seek('listings', { position: 50, labels: { place_id: 'name' } })
    expect(new URL(calls[2]!.url, 'http://x').searchParams.get('labels')).toBe('place_id.name')
  })

  it('asks for each record\'s photos and reads them with the page, downloading from the API\'s origin', async () => {
    const photo = { uri: 'private:1/a.jpg', name: 'a.jpg', type: 'image/jpeg', url: '/api/files/private/1/a.jpg?sig=x' }
    const { calls, fetch } = fakeFetch(() => json({ items: [{ id: 1 }], next_page_token: '', total_size_estimate: 1, photos: { 1: [photo] } }))
    const client = createClient({ fetch, baseUrl: 'https://api.test/api/v1' })
    const photos = { resource: 'listing_photos', field: 'listing_id', image: 'photo', sort: 'position' }
    const page = await client.list('listings', { photos })
    const sent = new URL(calls[0]!.url).searchParams
    expect([sent.get('photos'), sent.get('photos_order_by')]).toEqual(['listing_photos.listing_id.photo', 'position'])
    expect(page.photos).toEqual({ 1: [{ ...photo, url: 'https://api.test/api/files/private/1/a.jpg?sig=x' }] })
    await client.search('listings', { photos: { ...photos, sort: undefined } })
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ photos: 'listing_photos.listing_id.photo' })
  })

  it('uses a custom base URL and headers', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [], next_page_token: '', total_size_estimate: 0 }))
    await createClient({ fetch, baseUrl: 'http://api.test/api/v1', headers: () => ({ authorization: 'Bearer t' }) }).list('orders')
    expect(calls[0]!.url).toBe('http://api.test/api/v1/orders')
    expect(calls[0]!.init.headers).toMatchObject({ authorization: 'Bearer t' })
  })
})

describe('records and ETags', () => {
  it('round-trips the ETag through update', async () => {
    const { calls, fetch } = fakeFetch(({ init }) =>
      init.method === 'PATCH' ? json({ id: 'a', status: 'shipped' }, { headers: { etag: '"t2"' } }) : json({ id: 'a', status: 'draft' }, { headers: { etag: '"t1"' } }),
    )
    const client = createClient({ fetch })
    const { record, etag } = await client.get('orders', 'a')
    expect(etag).toBe('"t1"')
    const updated = await client.update('orders', record.id as string, { status: 'shipped' }, etag)
    expect(updated.etag).toBe('"t2"')
    expect(calls[1]!.init.method).toBe('PATCH')
    expect(calls[1]!.init.headers).toMatchObject({ 'if-match': '"t1"', 'content-type': 'application/json' })
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ status: 'shipped' })
  })

  it('encodes composite keys', async () => {
    const { calls, fetch } = fakeFetch(() => json({}))
    await createClient({ fetch }).get(lines, ['a/b', 2])
    expect(calls[0]!.url).toBe('/api/v1/lines/a%2Fb,2')
  })

  it("keeps a composite key given as a record's address holds it", async () => {
    const { calls, fetch } = fakeFetch(() => json({}))
    const client = createClient({ fetch })
    await client.get(lines, encodeKey(['a/b, 50%', 2]))
    await client.remove(lines, '7,2')
    await client.get('orders', 'x,y/z')
    expect(calls.map((call) => call.url)).toEqual(['/api/v1/lines/a%2Fb%2C%2050%25,2', '/api/v1/lines/7,2', '/api/v1/orders/x,y%2Fz'])
  })

  it('encodes a single key, which may hold what ends a path segment', async () => {
    const { calls, fetch } = fakeFetch(() => json({}))
    await createClient({ fetch }).get('orders', '2026/001?draft#1')
    await createClient({ fetch }).undelete('orders', ['a/b'])
    await createClient({ fetch }).get('orders', '50%')
    expect(calls.map((call) => call.url)).toEqual(['/api/v1/orders/2026%2F001%3Fdraft%231', '/api/v1/orders/a%2Fb:undelete', '/api/v1/orders/50%25'])
  })

  it("reads a record's document with the token, as a file of its media type", async () => {
    const { calls, fetch } = fakeFetch(() => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }))
    const file = await createClient({ fetch, token: async () => 'person-token' }).document('orders', 7, 'pdf')
    expect(calls[0]!.url).toBe('/api/v1/orders/7/pdf')
    expect(calls[0]!.init.headers).toMatchObject({ authorization: 'Bearer person-token' })
    expect([file.type, await file.text()]).toEqual(['application/pdf', '%PDF'])
  })

  it('returns the Location of a created record', async () => {
    const { fetch } = fakeFetch(() => json({ id: 'n' }, { status: 201, headers: { etag: '"t1"', location: '/api/v1/orders/n' } }))
    const created = await createClient({ fetch }).create('orders', { status: 'draft' })
    expect(created).toEqual({ record: { id: 'n' }, etag: '"t1"', location: '/api/v1/orders/n' })
  })

  it('deletes with an optional If-Match', async () => {
    const { calls, fetch } = fakeFetch(() => new Response(null, { status: 204 }))
    await createClient({ fetch }).remove('orders', 'a', { etag: '"t1"' })
    expect(calls[0]!.init.method).toBe('DELETE')
    expect(calls[0]!.init.headers).toMatchObject({ 'if-match': '"t1"' })
  })
})

describe('files of another origin', () => {
  const photo = { uri: 'local:photos/a.jpg', name: 'a.jpg', type: 'image/jpeg', url: '/api/files/local/photos/a.jpg?expires=1&signature=x' }
  const elsewhere = { uri: 's3:photos/b.jpg', name: 'b.jpg', type: 'image/jpeg', url: 'https://cdn.example.com/photos/b.jpg' }

  it('download from the API that served them when the base URL is absolute', async () => {
    const { fetch } = fakeFetch((call) => (call.init.method === 'POST' ? json({ results: [{ op: 'update', resource: 'orders', record: { id: 1, photo }, etag: 'x' }] }) : json({ items: [{ id: 1, photo, other: elsewhere }], next_page_token: '', total_size_estimate: 1 })))
    const client = createClient({ baseUrl: 'https://desk.example.com/api/v1', fetch })
    const [item] = (await client.list('orders')).items
    expect(item).toEqual({ id: 1, photo: { ...photo, url: `https://desk.example.com${photo.url}` }, other: elsewhere })
    const [result] = (await client.batchWrite([{ op: 'update', resource: 'orders', key: 1, data: {} }])).results
    expect(result).toMatchObject({ record: { photo: { url: `https://desk.example.com${photo.url}` } } })
  })

  it('download their variants from there too', async () => {
    const card = { url: '/api/files/local/photos/a.jpg.card.webp?expires=1&signature=y', type: 'image/webp', width: 640 }
    const cdn = { url: 'https://cdn.example.com/photos/a.jpg.thumb.webp', type: 'image/webp' }
    const { fetch } = fakeFetch(() => json({ id: 1, photo: { ...photo, variants: { card, thumb: cdn } } }, { headers: { etag: '"1"' } }))
    const { record } = await createClient({ baseUrl: 'https://desk.example.com/api/v1', fetch }).get('orders', 1)
    expect(record).toEqual({ id: 1, photo: { ...photo, url: `https://desk.example.com${photo.url}`, variants: { card: { ...card, url: `https://desk.example.com${card.url}` }, thumb: cdn } } })
  })

  it('link a variant by name, or the file itself without one', () => {
    const file = { ...photo, variants: { card: { url: '/card.webp', type: 'image/webp' } } }
    expect(fileUrl(file, 'card')).toBe('/card.webp')
    expect(fileUrl(file, 'thumb')).toBe(photo.url)
    expect(fileUrl(file)).toBe(photo.url)
    expect(fileUrl({ uri: 'x:a.png', missing: true }, 'card')).toBeUndefined()
  })

  it('download from there wherever a form links them, in its answers and its layout, and its links to pages stay', async () => {
    const link = (href: string) => ({ type: 'Link', props: { href }, children: [] })
    const form = { name: 'co', view: { resource: 'co', createPage: { type: 'Show', props: {}, children: [link(photo.url), link('/terms'), link('/api/filestore'), link(elsewhere.url)] } }, submission: { key: '1', answers: { photo } } }
    const { fetch } = fakeFetch(() => json(form))
    const opened = await createClient({ baseUrl: 'https://desk.example.com/api/v1', fetch }).form('co')
    expect(opened.view).toMatchObject({ createPage: { children: [`https://desk.example.com${photo.url}`, '/terms', '/api/filestore', elsewhere.url].map(link) } })
    expect(opened.submission!.answers).toEqual({ photo: { ...photo, url: `https://desk.example.com${photo.url}` } })
    expect(await createClient({ fetch }).form('co')).toEqual(form)
  })

  it('keep the path the API answers when the base URL is a path', async () => {
    const { fetch } = fakeFetch(() => json({ id: 1, photo }, { headers: { etag: '"1"' } }))
    expect((await createClient({ fetch }).get('orders', 1)).record).toEqual({ id: 1, photo })
  })
})

describe('remove with a version', () => {
  it('sends If-Match and works without one', async () => {
    const { calls, fetch } = fakeFetch(() => new Response(null, { status: 204 }))
    const client = createClient({ fetch })
    await client.remove('orders', 'a', { etag: '*' })
    await client.remove('orders', 'b')
    expect(calls[0]!.init.headers).toMatchObject({ 'if-match': '*' })
    expect(calls[1]!.init.headers).not.toHaveProperty('if-match')
  })

  it('turns a 412 into PreconditionFailedError and keeps the record', async () => {
    const { fetch } = fakeFetch(() => problem({ type: 'urn:protobase:problem:precondition-failed', title: 'Precondition Failed', status: 412, detail: 'The record changed' }))
    const error = await createClient({ fetch }).remove('orders', 'a', { etag: '"old"' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PreconditionFailedError)
    expect((error as PreconditionFailedError).status).toBe(412)
  })
})

describe('undelete', () => {
  it('posts to the :undelete method of the record', async () => {
    const { calls, fetch } = fakeFetch(() => json({ id: 'a' }, { headers: { etag: '"t3"' } }))
    const restored = await createClient({ fetch }).undelete('products', 7)
    expect(calls[0]!.url).toBe('/api/v1/products/7:undelete')
    expect(calls[0]!.init.method).toBe('POST')
    expect(restored).toEqual({ record: { id: 'a' }, etag: '"t3"' })
  })

  it('reports a record that is not deleted as a 409', async () => {
    const { fetch } = fakeFetch(() => problem({ type: 'urn:protobase:problem:conflict', title: 'Conflict', status: 409, detail: 'Not deleted' }))
    const error = (await createClient({ fetch }).undelete('products', 7).catch((e: unknown) => e)) as ApiError
    expect(error.status).toBe(409)
  })
})

describe('generate', () => {
  it("posts the AI action's name to the record's :generate method and resolves to the record as written", async () => {
    const { calls, fetch } = fakeFetch(() => json({ id: 12, priority: 'high', etag: '"t4"' }, { headers: { etag: '"t4"' } }))
    const written = await createClient({ fetch }).generate('tickets', 12, 'triage')
    expect([calls[0]!.url, calls[0]!.init.method, JSON.parse(String(calls[0]!.init.body))]).toEqual(['/api/v1/tickets/12:generate', 'POST', { action: 'triage' }])
    expect(written).toMatchObject({ record: { id: 12, priority: 'high' }, etag: '"t4"' })
  })
})

describe('createFrom', () => {
  it("posts the create action's name and answers to the record's :create method and resolves to the record it made", async () => {
    const { calls, fetch } = fakeFetch(() => json({ id: 3, kind: 'vm.start', etag: '"o1"' }, { status: 201, headers: { etag: '"o1"' } }))
    const made = await createClient({ fetch }).createFrom('vms', 12, 'start', { note: 'Now' })
    expect([calls[0]!.url, calls[0]!.init.method, JSON.parse(String(calls[0]!.init.body))]).toEqual(['/api/v1/vms/12:create', 'POST', { action: 'start', inputs: { note: 'Now' } }])
    expect(made).toMatchObject({ record: { id: 3, kind: 'vm.start' }, etag: '"o1"' })
  })
})

describe('updateFrom', () => {
  it("posts the update action's name and answers to the record's :update method with the ETag the caller saw", async () => {
    const { calls, fetch } = fakeFetch(() => json({ id: 12, status: 'paused', etag: '"v2"' }, { headers: { etag: '"v2"' } }))
    const written = await createClient({ fetch }).updateFrom('hosts', 12, 'pause', { reason: 'Disk swap' }, '"v1"')
    expect([calls[0]!.url, calls[0]!.init.method, JSON.parse(String(calls[0]!.init.body))]).toEqual(['/api/v1/hosts/12:update', 'POST', { action: 'pause', inputs: { reason: 'Disk swap' } }])
    expect(new Headers(calls[0]!.init.headers).get('if-match')).toBe('"v1"')
    expect(written).toMatchObject({ record: { id: 12, status: 'paused' }, etag: '"v2"' })
  })
})

describe('comments', () => {
  const wire = { id: '3', created_at: '2026-10-18T09:00:00.000Z', body: 'Hi @Bo', author: { id: 'ann', name: 'Ann' }, mentions: [{ id: 'bo' }] }

  it('reads a page of a record\'s comments, its times in camelCase', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [wire], next_page_token: '3' }))
    const page = await createClient({ fetch }).comments('tickets', 12, { pageSize: 5, pageToken: '9' })
    expect(calls[0]!.url).toBe('/api/v1/tickets/12:comments?page_size=5&page_token=9')
    expect(page).toEqual({ items: [{ id: '3', createdAt: '2026-10-18T09:00:00.000Z', body: 'Hi @Bo', author: { id: 'ann', name: 'Ann' }, mentions: [{ id: 'bo' }] }], nextPageToken: '3' })
  })

  it('posts a comment with the users it mentions', async () => {
    const { calls, fetch } = fakeFetch(() => json(wire, { status: 201 }))
    const posted = await createClient({ fetch }).comment('tickets', 12, { body: 'Hi @Bo', mentions: ['bo'] })
    expect([calls[0]!.url, calls[0]!.init.method, JSON.parse(String(calls[0]!.init.body))]).toEqual(['/api/v1/tickets/12:comments', 'POST', { body: 'Hi @Bo', mentions: ['bo'] }])
    expect(posted.createdAt).toBe('2026-10-18T09:00:00.000Z')
  })

  it('asks whom a comment may mention by part of a name', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [{ id: 'bo', name: 'Bo de Vries' }] }))
    expect(await createClient({ fetch }).mentionable('tickets', 12, 'de v')).toEqual([{ id: 'bo', name: 'Bo de Vries' }])
    expect(calls[0]!.url).toBe('/api/v1/tickets/12:mentionable?q=de+v')
  })
})

describe('batchWrite', () => {
  it('posts every operation to :batchWrite with keys and resource names in wire form', async () => {
    const { calls, fetch } = fakeFetch(() => json({ results: [{ id: 'a' }, {}] }))
    const result = await createClient({ fetch }).batchWrite([
      { op: 'update', resource: orders, key: 'a', data: { status: 'shipped' }, etag: '"t1"' },
      { op: 'reorder', resource: 'invoiceLines', field: 'position', keys: [3, 1, 2], etags: { 3: '"c"', 1: '"a"', 2: '"b"' } },
      { op: 'delete', resource: lines, key: ['x/y', 2], etag: '"d"' },
      { op: 'create', resource: 'invoiceLines', data: { description: 'New' }, ref: 'line' },
      { op: 'update', resource: 'invoices', key: { $ref: 'line', field: 'invoiceId' }, data: {} },
    ])
    expect(calls[0]!.url).toBe('/api/v1:batchWrite')
    expect(calls[0]!.init.method).toBe('POST')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      ops: [
        { op: 'update', resource: 'orders', key: 'a', data: { status: 'shipped' }, etag: '"t1"' },
        { op: 'reorder', resource: 'invoiceLines', field: 'position', keys: ['3', '1', '2'], etags: { 3: '"c"', 1: '"a"', 2: '"b"' } },
        { op: 'delete', resource: 'lines', key: 'x%2Fy,2', etag: '"d"' },
        { op: 'create', resource: 'invoiceLines', data: { description: 'New' }, ref: 'line' },
        { op: 'update', resource: 'invoices', key: { $ref: 'line', field: 'invoiceId' }, data: {} },
      ],
    })
    expect(result.results).toHaveLength(2)
  })

  it('rejects with the problem that names the failing operation, and a 412 as PreconditionFailedError', async () => {
    const stale = fakeFetch(() => problem({ type: 'urn:protobase:problem:precondition-failed', title: 'Precondition Failed', status: 412, detail: 'Operation 1 is stale', operation: 1 }))
    const error = await createClient({ fetch: stale.fetch }).batchWrite([{ op: 'delete', resource: 'orders', key: 'a' }]).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PreconditionFailedError)
    expect((error as ApiError).problem.operation).toBe(1)
  })
})

describe('permissions', () => {
  it('passes the per-resource permissions from /meta through', async () => {
    const permissions = { orders: { create: false, update: true, delete: false, conditional: ['delete'] } }
    const { fetch } = fakeFetch(() => json({ resources: [], views: [], permissions }, { headers: { etag: '"m1"' } }))
    const result = await createClient({ fetch }).meta()
    expect(result.status === 'modified' && result.meta.permissions).toEqual(permissions)
  })

  it('reports a 403 on a delete the server refuses for this record', async () => {
    const { fetch } = fakeFetch(() => problem({ type: 'urn:protobase:problem:access-denied', title: 'Forbidden', status: 403, detail: 'You may only delete orders you own.' }))
    const error = (await createClient({ fetch }).remove('orders', 'a', { etag: '"t1"' }).catch((e: unknown) => e)) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(403)
    expect(error.slug).toBe('access-denied')
    expect(error.message).toBe('You may only delete orders you own.')
  })
})

describe('errors', () => {
  it('maps 412 to PreconditionFailedError', async () => {
    const { fetch } = fakeFetch(() => problem({ type: 'urn:protobase:problem:precondition-failed', title: 'Precondition Failed', status: 412, detail: 'stale' }))
    const error = await createClient({ fetch }).update('orders', 'a', {}, '"old"').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PreconditionFailedError)
    expect((error as ApiError).slug).toBe('precondition-failed')
  })

  it('keeps filter error spans', async () => {
    const { fetch } = fakeFetch(() =>
      problem({
        type: 'urn:protobase:problem:invalid-filter',
        title: 'Bad Request',
        status: 400,
        detail: 'Unknown field',
        parameter: 'filter',
        errors: [{ code: 'unknown-field', message: 'Unknown field "stat"', hint: 'status', span: { start: 0, end: 4 } }],
      }),
    )
    const error = (await createClient({ fetch }).list('orders', { filter: 'stat = 1' }).catch((e: unknown) => e)) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(400)
    expect(error.filterErrors[0]?.span).toEqual({ start: 0, end: 4 })
    expect(error.message).toBe('Unknown field')
  })

  it('wraps responses that are not problem+json', async () => {
    const { fetch } = fakeFetch(() => new Response('<html>', { status: 502, statusText: 'Bad Gateway' }))
    const error = (await createClient({ fetch }).list('orders').catch((e: unknown) => e)) as ApiError
    expect(error.status).toBe(502)
    expect(error.slug).toBe('unknown')
  })

  it("reads a function's 422 that names its inputs' messages, each under the field it names", async () => {
    const { fetch } = fakeFetch(() => json({ errors: { pin: 'Wrong PIN', phone: 'Unknown number' } }, { status: 422, statusText: 'Unprocessable Content' }))
    const error = (await createClient({ fetch }).invoke('verify-caller', { body: {} }).catch((e: unknown) => e)) as ApiError
    expect(error.slug).toBe('invalid-input')
    expect(error.errors).toEqual([
      { field: 'pin', message: 'Wrong PIN' },
      { field: 'phone', message: 'Unknown number' },
    ])
    expect(error.message).toBe('Wrong PIN; Unknown number')
  })

  it('wraps a 422 whose errors are no messages by field, or another status with such a body, as any other answer', async () => {
    for (const [body, status] of [[{ errors: ['Wrong PIN'] }, 422], [{ errors: { pin: 3 } }, 422], [{ errors: {} }, 422], [{ errors: { pin: 'Wrong PIN' } }, 400]] as const) {
      const { fetch } = fakeFetch(() => json(body, { status }))
      const error = (await createClient({ fetch }).invoke('verify-caller', { body: {} }).catch((e: unknown) => e)) as ApiError
      expect(error.slug).toBe('unknown')
      expect(error.errors).toEqual([])
    }
  })
})

describe('functionSocketUrl', () => {
  it('is the socket of a function beside the API, with its query', () => {
    const client = createClient({ baseUrl: 'https://app.example/api/v1' })
    expect(client.functionSocketUrl('call', { key: '7' })).toBe('wss://app.example/api/functions/call?key=7')
    expect(client.functionSocketUrl('room call')).toBe('wss://app.example/api/functions/room%20call')
  })

  it('is on socketOrigin when a view forwards the API but not its sockets', () => {
    for (const baseUrl of ['pbws://app.example/api/v1', 'https://app.example.pbws.invalid/api/v1']) {
      const client = createClient({ baseUrl, socketOrigin: 'https://app.example' })
      expect(client.functionSocketUrl('call', { key: '7' })).toBe('wss://app.example/api/functions/call?key=7')
    }
  })

  it('puts a relative baseUrl on socketOrigin where there is no page', () => {
    expect(globalThis.location).toBeUndefined()
    expect(createClient({ socketOrigin: 'https://app.example' }).functionSocketUrl('call')).toBe('wss://app.example/api/functions/call')
  })
})

describe('invoke', () => {
  it('calls a function beside the API with the token: GET without a body, POST with JSON', async () => {
    const { calls, fetch } = fakeFetch(() => json({ ok: true }))
    const client = createClient({ fetch, baseUrl: '/api/v1', token: async () => 'tok' })
    expect(await client.invoke('hello')).toEqual({ ok: true })
    await client.invoke('send-invoice', { body: { orderId: 7 }, path: '/now', query: { dry: 'true' } })
    await client.invoke('orders', { method: 'DELETE', path: '/7' })

    expect(calls.map(({ url, init }) => [init.method, url, init.body])).toEqual([
      ['GET', '/api/functions/hello', undefined],
      ['POST', '/api/functions/send-invoice/now?dry=true', '{"orderId":7}'],
      ['DELETE', '/api/functions/orders/7', undefined],
    ])
    expect(calls[0]!.init.headers).toMatchObject({ authorization: 'Bearer tok' })
    expect(calls[0]!.init.cache).toBeUndefined()
  })

  it('posts a file as it is, with its type and its name, which may hold any letters', async () => {
    const { calls, fetch } = fakeFetch(() => json({ rows: 2 }))
    const file = new File(['a,b'], 'Gäste 2026.csv', { type: 'text/csv' })
    expect(await createClient({ fetch }).invoke('read-import', { raw: file })).toEqual({ rows: 2 })
    expect(calls[0]!.init.method).toBe('POST')
    expect(calls[0]!.init.body).toBe(file)
    expect(calls[0]!.init.headers).toMatchObject({ 'content-type': 'text/csv', 'content-disposition': "attachment; filename*=UTF-8''G%C3%A4ste%202026.csv" })
  })

  it('passes a cache policy to the request, such as no-store for an answer only its caller may see', async () => {
    const { calls, fetch } = fakeFetch(() => json({ ok: true }))
    await createClient({ fetch }).invoke('chart', { cache: 'no-store' })
    expect(calls[0]!.init.cache).toBe('no-store')
  })

  it('takes no only-if-cached, which fetch refuses without a same-origin mode', () => {
    const options: InvokeOptions = {
      // @ts-expect-error only-if-cached is not a cache mode the client sends
      cache: 'only-if-cached',
    }
    expect(options.cache).toBe('only-if-cached')
  })

  it('resolves to text or nothing when the function answers so, and rejects with its problem', async () => {
    const answers = [new Response('pong', { headers: { 'content-type': 'text/plain' } }), new Response(null, { status: 204 }), problem({ status: 403, title: 'Forbidden', type: 'urn:protobase:problem:function-forbidden', detail: 'No' })]
    const { fetch } = fakeFetch(() => answers.shift()!)
    const client = createClient({ fetch })
    expect(await client.invoke('ping')).toBe('pong')
    expect(await client.invoke('noop', { method: 'POST' })).toBeUndefined()
    await expect(client.invoke('report')).rejects.toBeInstanceOf(ApiError)
  })

  it('resolves to a Blob of its type when the function answers something other than JSON or text', async () => {
    const pdf = new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xff]), { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="invoice.pdf"' } })
    const { fetch } = fakeFetch(() => pdf)
    const blob = await createClient({ fetch }).invoke<Blob>('preview')
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('application/pdf')
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0x25, 0x50, 0x44, 0x46, 0xff])
  })
})

describe('public forms', () => {
  it('reads a form and its bot check beside the API, and sends it with the solved check', async () => {
    const challenge = { parameters: { algorithm: 'SHA-256', nonce: 'aa', salt: 'bb', cost: 1, keyLength: 32, keyPrefix: 'cc' }, signature: 'dd' }
    const answers = [json({ name: 'contact', fields: ['name'], thanks: 'Thanks!' }), json(challenge), new Response(null, { status: 204 })]
    const { calls, fetch } = fakeFetch(() => answers.shift()!)
    const client = createClient({ fetch })
    expect(await client.form('contact')).toMatchObject({ name: 'contact', thanks: 'Thanks!' })
    expect(await client.formChallenge('contact')).toEqual(challenge)
    const proof = { challenge, solution: { counter: 7, derivedKey: 'ee' } }
    expect(await client.submitForm('contact', { name: 'Ada' }, proof, '3')).toBeUndefined()
    expect(calls.map(({ url, init }) => [init.method, url, init.body])).toEqual([
      ['GET', '/api/forms/contact', undefined],
      ['GET', '/api/forms/contact:challenge', undefined],
      ['POST', '/api/forms/contact', JSON.stringify({ values: { name: 'Ada' }, proof, version: '3' })],
    ])
  })

  it('lists the forms about a record, and reads and sends one about it', async () => {
    const answers = [json({ forms: [] }), json({ name: 'inspection' }), new Response(null, { status: 204 })]
    const { calls, fetch } = fakeFetch(() => answers.shift()!)
    const client = createClient({ fetch })
    const about = { resource: 'jobs', key: 'a/7' }
    expect(await client.forms(about)).toEqual({ forms: [] })
    await client.form('inspection', about)
    await client.submitForm('inspection', { notes: 'Fine' }, undefined, undefined, about)
    expect(calls.map(({ url, init }) => [init.method, url, init.body])).toEqual([
      ['GET', '/api/forms?about=jobs%2Fa%2F7', undefined],
      ['GET', '/api/forms/inspection?about=jobs%2Fa%2F7', undefined],
      ['POST', '/api/forms/inspection', JSON.stringify({ values: { notes: 'Fine' }, about: 'jobs/a/7' })],
    ])
  })

  it('rejects a refused submission with its field problems, as a create does', async () => {
    const { fetch } = fakeFetch(() => problem({ status: 400, title: 'Bad Request', type: 'urn:protobase:problem:invalid-record', detail: 'email', errors: [{ field: 'email', code: 'required', message: '"email" is required' }] }))
    const refused = await createClient({ fetch }).submitForm('contact', {}, { challenge: { parameters: {} as never }, solution: { counter: 0, derivedKey: '' } }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(ApiError)
    expect((refused as ApiError).errors).toEqual([{ field: 'email', code: 'required', message: '"email" is required' }])
  })
})

describe('meta', () => {
  it('sends If-None-Match and understands 304', async () => {
    const { calls, fetch } = fakeFetch(({ init }) => (init.headers && 'if-none-match' in init.headers ? new Response(null, { status: 304 }) : json({ resources: [], views: [] }, { headers: { etag: '"m1"' } })))
    const client = createClient({ fetch })
    const first = await client.meta()
    expect(first).toEqual({ status: 'modified', meta: { resources: [], views: [] }, etag: '"m1"' })
    const second = await client.meta('"m1"')
    expect(second).toEqual({ status: 'unchanged' })
    expect(calls[1]!.init.headers).toMatchObject({ 'if-none-match': '"m1"' })
  })

  it('reads /meta beside the API, not inside it', async () => {
    const { calls, fetch } = fakeFetch(() => json({ resources: [], views: [] }, { headers: { etag: '"m1"' } }))
    await createClient({ fetch, baseUrl: '/api/v1' }).meta()
    expect(calls[0]!.url).toBe('/api/meta')
  })

  it('reports X-Meta-Version', async () => {
    const seen: string[] = []
    const { fetch } = fakeFetch(() => json({ items: [], next_page_token: '', total_size_estimate: 0 }, { headers: { 'x-meta-version': 'v9' } }))
    await createClient({ fetch, onMetaVersion: (version) => seen.push(version) }).list('orders')
    expect(seen).toEqual(['v9'])
  })
})

describe('aggregates', () => {
  it('reads facets, series and a seek page', async () => {
    const { calls, fetch } = fakeFetch(({ url }) => {
      if (url.includes(':facets')) return json({ field: 'status', facets: [{ value: 'draft', count: 3 }] })
      if (url.includes(':series')) return json({ field: 'createdAt', granularity: 'day', time_zone: 'UTC', points: [{ bucket: 'b', count: 1 }] })
      return json({ items: [{ id: 1 }], next_page_token: 'next', prev_page_token: 'prev', total_size_estimate: 9 })
    })
    const client = createClient({ fetch })
    expect(await client.facets('orders', 'status', { filter: 'paid = true', limit: 5 })).toEqual([{ value: 'draft', count: 3 }])
    expect((await client.series('orders', { field: 'createdAt', range: '30d', granularity: 'day', timeZone: 'UTC' })).timeZone).toBe('UTC')
    const page = await client.seek('orders', { orderBy: 'createdAt desc', position: 500, pageSize: 40 })
    expect(page).toMatchObject({ items: [{ id: 1 }], nextPageToken: 'next', prevPageToken: 'prev' })
    expect(new URL(calls[2]!.url, 'http://x').pathname).toBe('/api/v1/orders:seek')
    expect(new URL(calls[0]!.url, 'http://x').searchParams.get('limit')).toBe('5')
    expect(new URL(calls[1]!.url, 'http://x').searchParams.get('time_zone')).toBe('UTC')
    expect(new URL(calls[2]!.url, 'http://x').searchParams.get('position')).toBe('500')
  })

  it('asks for the names of the records a relation\'s facets point at', async () => {
    const { calls, fetch } = fakeFetch(() => json({ field: 'place_id', facets: [{ value: 12, count: 3, label: 'Amsterdam' }, { value: 13, count: 1 }] }))
    expect(await createClient({ fetch }).facets('listings', 'place_id', { label: 'name' })).toEqual([{ value: 12, count: 3, label: 'Amsterdam' }, { value: 13, count: 1 }])
    expect(new URL(calls[0]!.url, 'http://x').searchParams.get('label')).toBe('name')
  })
})

describe('map', () => {
  it('asks for the records in a bounding box at a zoom, and reads records or buckets', async () => {
    const bucket = { count: 240, latitude: 52.37, longitude: 4.89, bounds: { south: 52.3, west: 4.8, north: 52.4, east: 4.95 } }
    const { calls, fetch } = fakeFetch(() => json({ items: [], buckets: [bucket], total_size: 240 }))
    const result = await createClient({ fetch }).map('listings', { latitude: 'lat', longitude: 'lng', zoom: 9, filter: 'lat >= 52 AND lat <= 53', orderBy: 'id', fields: ['id', 'lat', 'lng'] })
    expect(result).toEqual({ items: [], buckets: [bucket], totalSize: 240 })
    const url = new URL(calls[0]!.url, 'http://x')
    expect(url.pathname).toBe('/api/v1/listings:map')
    expect(Object.fromEntries(url.searchParams)).toEqual({ latitude: 'lat', longitude: 'lng', zoom: '9', filter: 'lat >= 52 AND lat <= 53', order_by: 'id', fields: 'id,lat,lng' })
  })

  it('asks for the names of related records and reads them with the records', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [{ id: 1, place_id: '12' }], buckets: [], total_size: 1, labels: { place_id: { '12': 'Amsterdam' } } }))
    const result = await createClient({ fetch }).map('listings', { latitude: 'lat', longitude: 'lng', zoom: 16, labels: { place_id: 'name' } })
    expect(new URL(calls[0]!.url, 'http://x').searchParams.get('labels')).toBe('place_id.name')
    expect(result.labels).toEqual({ place_id: { '12': 'Amsterdam' } })
  })

  it('asks for the records\' photos and reads them with the records', async () => {
    const { calls, fetch } = fakeFetch(() => json({ items: [{ id: 1 }], buckets: [], total_size: 1, photos: {} }))
    const result = await createClient({ fetch }).map('listings', { latitude: 'lat', longitude: 'lng', zoom: 16, photos: { resource: 'listing_photos', field: 'listing_id', image: 'photo' } })
    expect(new URL(calls[0]!.url, 'http://x').searchParams.get('photos')).toBe('listing_photos.listing_id.photo')
    expect(result.photos).toEqual({})
  })
})

describe('upload', () => {
  it('posts the raw file with its name and type, and answers with the ticket', async () => {
    const result = { value: 'private:1/a.png?name=a.png&size=3&exp=1&sig=x', file: { name: 'a.png', type: 'image/png', size: 3 }, derived: {} }
    const { calls, fetch } = fakeFetch(() => json(result, { status: 201 }))
    const sent: number[] = []
    const uploaded = await createClient({ fetch, token: async () => 'tok' }).upload(orders, 'image', new File(['abc'], 'a.png', { type: 'image/png' }), { onProgress: (bytes) => sent.push(bytes) })
    expect(uploaded).toEqual(result)
    expect(calls[0]!.url).toBe('/api/v1/orders:upload?field=image&name=a.png')
    expect(calls[0]!.init.headers).toMatchObject({ 'content-type': 'image/png', authorization: 'Bearer tok' })
    expect(await new Response(calls[0]!.init.body as Blob).text()).toBe('abc')
    // Without XMLHttpRequest (Node) the progress comes once, at the end
    expect(sent).toEqual([3])
  })

  it('sends a blob without a name as an octet stream, and rejects with the problem', async () => {
    const { calls, fetch } = fakeFetch(() => problem({ type: 'urn:protobase:problem:unsupported-type', title: 'Unsupported Media Type', status: 415, detail: 'This field takes image/*; the file is application/pdf' }))
    const error = await createClient({ fetch }).upload('orders', 'image', new Blob(['%PDF'])).catch((caught: unknown) => caught)
    expect(calls[0]!.url).toBe('/api/v1/orders:upload?field=image')
    expect(calls[0]!.init.headers).toMatchObject({ 'content-type': 'application/octet-stream' })
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).slug).toBe('unsupported-type')
  })

  it('uploads to a form by its version, or to one opened again by its key', async () => {
    const { fetch, calls } = fakeFetch(() => json({ value: 'ticket' }, { status: 201 }))
    const { uploadToForm } = createClient({ fetch })
    await uploadToForm('co-reading', 'meter', new Blob(['abc']), { version: '3' })
    await uploadToForm('co-reading', 'meter', new Blob(['abc']), { version: '3', submission: '7' })
    expect(calls.map(({ url }) => url)).toEqual(['/api/forms/co-reading:upload?field=meter&version=3', '/api/forms/co-reading:upload?field=meter&submission=7'])
  })
})

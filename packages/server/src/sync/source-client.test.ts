import { afterEach, describe, expect, it, vi } from 'vitest'
import { syncSource } from '@protobase/schema'
import { sourceClient } from './source-client'
import { SourceError } from './source-error'

const sourceAt = (url: string, headers?: () => Promise<Record<string, string>>) => syncSource({ name: 'crm', url, every: '1 minute', ...(headers && { headers }) })
const failingHeaders = () => Promise.reject(new Error('the token could not be renewed'))

describe('asking a source', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it('sends a header once, the source\'s own in place of ours, whatever case its name is in', async () => {
    const fetched = vi.fn(async (_url: string, _init: { headers: Headers }) => new Response('{}'))
    vi.stubGlobal('fetch', fetched)
    const client = sourceClient(sourceAt('https://crm.test', async () => ({ Accept: 'application/vnd.crm+json', 'Content-Type': 'application/json; charset=utf-8', Authorization: 'Bearer mock' })))
    await client.read('contacts', { request: { method: 'POST', path: 'contacts/search', body: {}, headers: { AUTHORIZATION: 'Bearer other' } } }, new AbortController().signal)
    expect(Object.fromEntries(fetched.mock.calls[0]![1].headers)).toEqual({ accept: 'application/vnd.crm+json', 'content-type': 'application/json; charset=utf-8', authorization: 'Bearer other' })
  })

  it('goes over https only, but for a source on this machine', () => {
    for (const url of ['https://crm.test', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000']) expect(() => sourceClient(sourceAt(url))).not.toThrow()
    for (const url of ['http://crm.test', 'http://localhost.crm.test', 'ftp://crm.test', 'crm.test']) expect(() => sourceClient(sourceAt(url))).toThrow('Sync source "crm": its url must be https')
  })

  it('fails as a source that gives no answer when its headers cannot be had', async () => {
    const asked = sourceClient(sourceAt('https://crm.test', failingHeaders)).read('contacts', {}, new AbortController().signal)
    await expect(asked).rejects.toMatchObject({ name: 'SourceError', kind: 'failed', unreachable: true, message: 'GET contacts: the token could not be renewed' })
  })

  it('takes a 401 to be about the app, also in a person\'s name, unless people have a sign-in of their own', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
    const ben = { id: 'p2', email: 'ben@crm.test', userId: 'user-ben' }
    const kindFor = (ownSignIn: boolean | undefined, user?: typeof ben) => {
      const source = syncSource({ name: 'crm', url: 'https://crm.test', every: '1 minute', headers: ({ user: as }) => ({ authorization: 'Bearer mock', nonce: crypto.randomUUID(), ...(as && { as: as.id }) }), users: { path: 'people', rows: 'people', id: 'id', email: 'mail', ...(ownSignIn !== undefined && { ownSignIn }) } })
      return sourceClient(source).send({ method: 'PATCH', path: 'contacts/1' }, new AbortController().signal, user).then(() => undefined, (error: SourceError) => error.kind)
    }
    expect(await Promise.all([kindFor(undefined, ben), kindFor(false, ben), kindFor(true), kindFor(true, ben)])).toEqual(['failed', 'failed', 'failed', 'refused'])
  })

  it('is no failure of the source when the app itself stops', async () => {
    const asked = sourceClient(sourceAt('https://crm.test', failingHeaders)).read('contacts', {}, AbortSignal.abort())
    await expect(asked).rejects.not.toBeInstanceOf(SourceError)
  })
})

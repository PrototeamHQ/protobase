import { expect, it } from 'vitest'
import { cimdClientId, cimdDocument, redirectUri, resource } from './support/mcp-app'
import { checkGrants, issuer, mcp, person } from './support/issuer-matrix'

it('limits a dynamic client at a shared issuer', () => checkGrants('dynamic'))

it('requires a new Allow when a document changes while its permission screen is open', async () => {
  const app = await issuer()
  const { cookie } = app
  const approved = await app.authorize(cookie, cimdClientId, { resource })
  expect((await app.answer(cookie, app.queryOf(approved.location))).status).toBe(200)
  expect((await app.store.query('select device_name from session where device_name is not null')).rows).toEqual([{ device_name: cimdDocument.client_name }])
  const screen = await app.authorize(cookie, cimdClientId, { resource })
  const redirect_uris = [redirectUri, 'http://127.0.0.1:33418/another']
  const fetchClientMetadata = async () => Response.json({ ...cimdDocument, redirect_uris })
  const current = await app.restart({ mcp: { ...mcp, fetchClientMetadata } })
  const updated = await current.authorize(cookie, cimdClientId, { resource })
  const binding = (url: string) => new URLSearchParams(app.queryOf(url)).get('client_binding')
  expect(binding(updated.location)).not.toBe(binding(screen.location))
  const answer = await current.answer(cookie, app.queryOf(screen.location))
  expect(answer.status).toBe(200)
  const { url } = await answer.json() as { url: string }
  const next = await current.request(url, { cookie, headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' } })
  const fresh = next.headers.get('location')!
  expect(fresh.startsWith('/-/connect?')).toBe(true)
  expect(binding(fresh)).toBe(binding(updated.location))
  expect(await current.consents(person)).toEqual([])
  expect((await app.store.query('select device_name from session where device_name is not null')).rows).toEqual([])
})

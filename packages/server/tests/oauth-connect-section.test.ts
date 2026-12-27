import { expect, it } from 'vitest'
import { issued, issuer, nothing } from './support/issuer-matrix'
import { resource } from './support/mcp-app'

const section = { connectPageSection: 'choices' }
const functions = { choices: () => new Response(), renamed: () => new Response() }

it.each([true, false])('requires a new Allow when switching from choices enabled = %s', async (enabled) => {
  const app = await issuer({ mcp: enabled ? section : true }, functions)
  const { cookie } = app
  const client = await app.register()
  const { location, verifier } = await app.authorize(cookie, client, { connect_page_section: 'other' })
  const { url } = await (await app.resume(cookie, app.queryOf(location))).json() as { url: string }
  const signed = app.queryOf(url)
  expect(new URLSearchParams(signed).getAll('connect_page_section')).toEqual(enabled ? ['choices'] : [])
  const approval = await (await app.answer(cookie, signed)).json() as { url: string; consent_id: string }
  const code = new URL(approval.url).searchParams.get('code')!
  const first = await issued(await app.exchange(client, { code, verifier }))
  const request = new Request(resource, { headers: { authorization: `Bearer ${first.access_token}` } })
  const same = enabled ? await app.restart({ mcp: { connectPageSection: 'renamed' } }) : app
  expect(await same.authenticate.forScope('mcp', resource)(request)).toMatchObject({ client: { consentId: approval.consent_id } })
  const rotated = await issued(await same.refresh(client, first.refresh_token!))

  const changed = await app.restart({ mcp: enabled ? true : section })
  await expect(changed.authenticate.forScope('mcp', resource)(request)).rejects.toMatchObject({ status: 401 })
  await nothing(await changed.refresh(client, rotated.refresh_token!))
  // Retrying the first rotation must not return the cached response under the new policy.
  await nothing(await changed.refresh(client, first.refresh_token!))
  await nothing(await changed.answer(cookie, signed))
})

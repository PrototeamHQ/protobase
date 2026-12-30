import assert from 'node:assert/strict'
import { softwarePasskey } from '../../packages/server/tests/support/software-passkey'

const cookiesOf = (response) => response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')

const answered = async (request) => {
  const response = await request
  assert.equal(response.status, 200, `${response.url}: ${await response.clone().text()}`)
  return response
}

/** Signs in on `base` with the password, adds a passkey, and signs in with it: the four calls that need the passkey library. */
export const addPasskeyAndSignIn = async (base, { email, password }) => {
  const { origin } = new URL(base)
  const get = (route, cookie = '') => answered(fetch(`${base}/api/auth/${route}`, { headers: { cookie } }))
  const post = (route, body, cookie = '') => answered(fetch(`${base}/api/auth/${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify(body) }))

  const key = softwarePasskey()
  const session = cookiesOf(await post('sign-in/email', { email, password }))
  const registration = await get('passkey/generate-register-options', session)
  const { challenge, rp } = await registration.json()
  await post('passkey/verify-registration', { response: key.register({ challenge, rpId: rp.id, origin }) }, `${session}; ${cookiesOf(registration)}`)

  const asked = await get('passkey/generate-authenticate-options')
  const options = await asked.json()
  const signedIn = await post('passkey/verify-authentication', { response: key.answer({ challenge: options.challenge, rpId: options.rpId, origin }) }, cookiesOf(asked))
  assert.equal((await signedIn.json()).user.email, email)
}

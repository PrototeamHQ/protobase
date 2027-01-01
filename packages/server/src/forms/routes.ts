import { Hono } from 'hono'
import { anonymousSession } from '../anonymous'
import type { Deps } from '../deps'
import { badRequest, HttpProblem, notFound } from '../problem'
import type { AdminEnv } from '../types'
import { runWrite } from '../write-pipeline'
import { formResponse } from './form-response'
import { acceptedTags } from '../locale/request-locale'
import { clientAddress } from './rate-limit'
import type { FormsRuntime } from './runtime'

const refusedProof = {
  invalid: 'The check that you are not a bot failed; send the form again',
  expired: 'The check that you are not a bot expired; send the form again',
  replayed: 'This check was already used; send the form again',
}

/**
 * Beside the API, without sign-in: `GET <systemPath>/forms/<name>` describes a public form, `GET .../<name>:challenge`
 * hands out a bot check, and `POST .../<name>` with `{ values, proof }` creates the record as the anonymous role, limited
 * to the form's fields, after the rate limit and the check. It answers `204`: the visitor never reads the record back.
 */
export const formRoutes = (deps: Deps, runtime: FormsRuntime) => {
  const app = new Hono<AdminEnv>()
  const find = (target: string) => {
    const colon = target.indexOf(':')
    const form = runtime.forms.get(colon < 0 ? target : target.slice(0, colon))
    if (!form) throw notFound(`There is no form "${colon < 0 ? target : target.slice(0, colon)}"`)
    return { form, action: colon < 0 ? '' : target.slice(colon + 1) }
  }

  app.get('/:target', async (c) => {
    const { form, action } = find(c.req.param('target'))
    if (action === 'challenge') return c.json(await runtime.challenges.issue(form.template.name), 200, { 'Cache-Control': 'no-store' })
    if (action !== '') throw notFound(`There is no method ":${action}"`)
    // Its texts are in the visitor's language, which a cache between must keep apart
    c.header('Vary', 'Accept-Language', { append: true })
    return c.json(formResponse(deps, form, acceptedTags(c.req.header('accept-language') ?? '')))
  })

  app.post('/:target', async (c) => {
    const { form, action } = find(c.req.param('target'))
    if (action !== '') throw notFound(`There is no method ":${action}"`)
    const wait = await deps.limiter.take(`forms|${form.template.name}|${clientAddress(c.req.raw.headers)}`, { window: 60, max: form.template.perMinute })
    if (wait > 0) throw new HttpProblem(429, 'too-many-submissions', 'Too Many Requests', 'This form was sent too often; wait a minute and send it again', {}, { 'Retry-After': String(wait) })
    const body = await c.req.json()
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw badRequest('invalid-submission', 'Send the form as { values, proof }')
    const { values, proof } = body as { values?: unknown; proof?: unknown }
    const verdict = await runtime.challenges.verify(form.template.name, proof)
    if (verdict !== 'ok') throw badRequest('bot-check-failed', refusedProof[verdict])
    await runWrite(deps, deps.registry.find(form.model.name)!, anonymousSession(), { operation: 'create', body: values }, form)
    return c.body(null, 204)
  })

  return app
}

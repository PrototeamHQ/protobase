import { solveChallenge, type Challenge } from 'altcha-lib'
import { deriveKey } from 'altcha-lib/algorithms/web/sha'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

type Served = Awaited<ReturnType<typeof serve>>
type Person = 'books' | 'kim' | 'tim'

describe.skipIf(!(await postgresTemplateReady('empty')))('a form the business defines', () => {
  let app: Served
  let books: Awaited<ReturnType<Served['as']>>
  beforeAll(async () => {
    app = await serve('forms()', rolesWithoutCompanies)
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  const made = async (route: string, body: object) => {
    const answer = await books(route, body)
    expect(answer.status, JSON.stringify(answer.body)).toBe(201)
    return answer.body
  }
  const publish = (template: { id: string }) => books(`form_templates/${template.id}:create`, { action: 'publish' })
  const form = async (name: string, as?: Person) => {
    const response = await app.request(`/api/forms/${name}`, { ...(as && { as }) })
    return { status: response.status, cached: response.headers.get('cache-control'), body: await response.json() }
  }
  const send = async (name: string, body: object, as?: Person) => {
    const response = await app.request(`/api/forms/${name}`, { ...(as && { as }), body })
    return { status: response.status, body: response.status === 204 ? undefined : await response.json() }
  }

  it('is published, filled in by who may, and every one of its kind is found by its answers', async () => {
    const template = await made('form_templates', { name: 'CO reading' })
    expect(template).toMatchObject({ slug: 'co-reading', access: 'signed_in' })
    expect((await publish(template)).body.detail).toContain('Add a question before you publish the form')
    const ppm = await made('form_questions', { template_id: template.id, position: 1, label: 'CO (ppm)', type: 'number', required: true })
    const result = await made('form_questions', { template_id: template.id, position: 2, label: 'Result', type: 'choice', choices: 'Pass\nFail', required: true })
    await made('form_questions', { template_id: template.id, position: 3, label: 'Left safe', type: 'yes_no' })
    expect([ppm.key, result.key]).toEqual(['co_ppm', 'result'])

    expect((await form('co-reading', 'books')).status).toBe(404)
    expect((await publish(template)).status).toBe(201)

    expect((await form('co-reading')).status).toBe(401)
    expect((await form('co-reading', 'kim')).status).toBe(404)
    const opened = await form('co-reading', 'books')
    expect(opened.body).toMatchObject({ title: 'CO reading', access: 'signed_in', fields: ['co_ppm', 'result', 'left_safe'], view: { fields: { co_ppm: { label: 'CO (ppm)' } } } })

    // What a signed-in person reads is theirs alone, also for a cache between
    expect(opened.cached).toBe('private, no-store')

    const { version } = opened.body
    const refused = await send('co-reading', { version, values: { co_ppm: 'high', result: 'Pass' } }, 'books')
    expect([refused.status, refused.body.errors]).toEqual([422, [expect.objectContaining({ field: 'co_ppm', code: 'invalid-value' })]])
    expect((await send('co-reading', { version, values: { co_ppm: '3', result: 'Pass' } }, 'kim')).status).toBe(404)
    expect(await send('co-reading', { version, values: { co_ppm: '3', result: 'Pass', left_safe: true } }, 'books')).toEqual({ status: 204, body: undefined })
    expect((await send('co-reading', { version, values: { co_ppm: '35.5', result: 'Fail' } }, 'books')).status).toBe(204)

    const high = `template_id = ${template.id} AND related(id, form_answers.submission_id, (template_id = ${template.id} AND question = "co_ppm" AND number_value > 30))`
    const found = await books(`form_submissions?filter=${encodeURIComponent(high)}`)
    expect(found.body.items).toEqual([expect.objectContaining({ title: 'CO reading', answers: { co_ppm: '35.5', result: 'Fail' }, submitted_by: 'books' })])
    const answers = await books(`form_answers?filter=${encodeURIComponent(`template_id = ${template.id} AND question = "left_safe"`)}`)
    expect(answers.body.items).toEqual([expect.objectContaining({ label: 'Left safe', answer: 'Yes' })])
  })

  it('keeps what was sent, by the wording it was asked in, when its questions change', async () => {
    const { body: { items: [template] } } = await books(`form_templates?filter=${encodeURIComponent('slug = "co-reading"')}`)
    const { body: { items: [before] } } = await books(`form_submissions?order_by=id`)
    const { body: { version } } = await form('co-reading', 'books')
    const { body: { items: [ppm] } } = await books(`form_questions?filter=${encodeURIComponent(`template_id = ${template.id}`)}&order_by=position`)
    expect((await books(`form_questions/${ppm.id}`, { label: 'Carbon monoxide', type: 'text' }, 'PATCH')).body).toMatchObject({ key: 'carbon_monoxide' })
    expect((await publish(template)).body).toMatchObject({ number: 2 })

    expect((await form('co-reading', 'books')).body.fields).toEqual(['carbon_monoxide', 'result', 'left_safe'])
    // Someone who had the page open sends what they were asked
    expect((await send('co-reading', { version, values: { co_ppm: '4', result: 'Pass' } }, 'books')).status).toBe(204)
    const { body: { items: labels } } = await books(`form_answers?filter=${encodeURIComponent(`submission_id = ${before.id}`)}&order_by=position`)
    expect(labels.map(({ label }: { label: string }) => label)).toEqual(['CO (ppm)', 'Result', 'Left safe'])
    expect((await books(`form_submissions/${before.id}`, { answers: {} }, 'PATCH')).status).toBe(403)
  })

  it('is filled in by who may only send it, who is told what is wrong and reads nothing back', async () => {
    const template = await made('form_templates', { name: 'Ladder check' })
    await made('form_questions', { template_id: template.id, position: 1, label: 'Steps', type: 'number', required: true })
    await publish(template)
    const { status, body: { fields, version } } = await form('ladder-check', 'tim')
    expect([status, fields]).toEqual([200, ['steps']])
    const refused = await send('ladder-check', { version, values: { steps: 'many' } }, 'tim')
    expect([refused.status, refused.body.errors]).toEqual([422, [expect.objectContaining({ field: 'steps', code: 'invalid-value' })]])
    expect((await send('ladder-check', { version, values: { steps: '9' } }, 'tim')).status).toBe(204)
    expect((await (await app.as('tim'))('form_submissions')).status).toBe(403)
    const { body: { items } } = await books(`form_submissions?filter=${encodeURIComponent(`template_id = ${template.id}`)}`)
    expect(items).toEqual([expect.objectContaining({ answers: { steps: '9' }, submitted_by: 'tim' })])
  })

  it('keeps its address and its questions in order while the form is edited', async () => {
    const template = await made('form_templates', { name: 'Van check' })
    const asked = await made('form_questions', { template_id: template.id, position: 1, label: 'Tyres', type: 'text', choices: ' ' })
    expect(asked.choices).toBeNull()
    await publish(template)
    const edit = (body: object) => books(`form_questions/${asked.id}`, body, 'PATCH')
    expect((await edit({ label: 'Tyres and rims' })).body.key).toBe('tyres')
    expect((await edit({ type: 'long_text' })).body.key).toBe('tyres')
    expect((await edit({ label: 'Tyres' })).body.key).toBe('tyres')
    expect((await edit({ type: 'choice', choices: 'Good\nWorn' })).body).toMatchObject({ key: 'tyres_2', choices: 'Good\nWorn' })
    expect((await edit({ type: 'number', choices: '' })).body).toMatchObject({ key: 'tyres_2', choices: null })
    expect((await books(`form_templates/${template.id}`, { slug: '' }, 'PATCH')).body).toMatchObject({ status: 400, errors: [{ field: 'slug' }] })
    expect((await books(`form_templates/${template.id}`, { name: 'Van inspection' }, 'PATCH')).body).toMatchObject({ slug: 'van-check' })
  })

  it('tells nothing of a form of another organization', async () => {
    await app.database.exec(`insert into forms.templates (id, organization_id, slug, name, thanks) values (900, 'other', 'theirs', 'Theirs', 'Thanks')`)
    await app.database.exec(`insert into forms.questions (organization_id, template_id, position, key, label, type) values ('other', 900, 1, 'name', 'Name', 'text')`)
    for (const id of [900, 901]) expect((await books('form_versions', { template_id: id })).body.detail).toContain('There is no such form')
    await app.database.exec(`insert into forms.versions (organization_id, template_id, number, questions) values ('other', 900, 1, '[{"key":"name","label":"Name","type":"text","required":false}]')`)
    expect((await form('theirs', 'books')).status).toBe(404)
    expect((await send('theirs', { values: {} }, 'books')).status).toBe(404)
    expect((await app.request('/api/forms/van-check:challenge')).status).toBe(404)
  })

  it('takes answers from anyone when it is public, behind the bot check, and from nobody once archived', async () => {
    const template = await made('form_templates', { name: 'How did we do?', slug: 'survey', access: 'public' })
    await made('form_questions', { template_id: template.id, position: 1, label: 'Your experience', type: 'long_text', required: true })
    await publish(template)
    expect((await form('survey')).body).toMatchObject({ access: 'public', fields: ['your_experience'] })
    expect((await send('survey', { values: { your_experience: 'Good' } })).status).toBe(400)
    const proof = async () => {
      const challenge = (await (await app.request('/api/forms/survey:challenge')).json()) as Challenge
      return { challenge, solution: await solveChallenge({ challenge, deriveKey }) }
    }
    expect(await send('survey', { values: { your_experience: 'Good' }, proof: await proof() })).toEqual({ status: 204, body: undefined })
    const { body: { items: results } } = await books(`form_submissions?filter=${encodeURIComponent(`template_id = ${template.id}`)}`)
    expect(results).toEqual([expect.objectContaining({ answers: { your_experience: 'Good' }, submitted_by: null })])
    // The form is the only way in: the resource's own API still takes nothing from a visitor
    expect((await app.request('/api/v1/form_submissions', { body: { version_id: results[0].version_id, answers: { your_experience: 'x' } } })).status).toBe(401)
    await books(`form_templates/${template.id}`, { archived: true }, 'PATCH')
    expect((await form('survey')).status).toBe(404)
  })
})

import { solveChallenge, type Challenge } from 'altcha-lib'
import { deriveKey } from 'altcha-lib/algorithms/web/sha'
import { sql } from 'kysely'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

type Served = Awaited<ReturnType<typeof serve>>
type Person = 'root' | 'books' | 'kim' | 'tim'

describe.skipIf(!(await postgresTemplateReady('empty')))('a form the business defines', () => {
  let app: Served
  let uploads: string
  let books: Awaited<ReturnType<Served['as']>>
  beforeAll(async () => {
    uploads = await mkdtemp(path.join(tmpdir(), 'protobase-form-files-'))
    vi.stubEnv('PROTOBASE_FILES_PRIVATE', `file://${uploads}`)
    app = await serve('forms()', rolesWithoutCompanies)
    books = await app.as('books')
    return async () => {
      await app.stop()
      vi.unstubAllEnvs()
      await rm(uploads, { recursive: true, force: true })
    }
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

  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52])
  const uploadTo = async (name: string, { question, version, as, bytes = png, type = 'image/png' }: { question: string; version?: string; as?: Person; bytes?: BodyInit; type?: string }) => {
    const response = await app.request(`/api/forms/${name}:upload?field=${question}&name=meter.png${version ? `&version=${version}` : ''}`, { ...(as && { as }), raw: bytes, type })
    return { status: response.status, body: await response.json() }
  }

  it('is published, filled in by who may, and every one of its kind is found by its answers', async () => {
    const template = await made('form_templates', { name: 'CO reading' })
    expect(template).toMatchObject({ slug: 'co-reading', access: 'signed_in' })
    expect(template.versions).toBe(0)
    expect((await books('form_templates', { name: 'CO  Reading!' })).body.errors).toEqual([expect.objectContaining({ field: 'slug', message: 'Another form has the address "co-reading"' })])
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
    // Whoever may change what was sent keeps to what was asked
    const at = `/api/forms/co-reading?submission=${before.id}`
    const { submission } = (await (await app.request(at, { as: 'books' })).json()) as { submission: { etag: string } }
    const emptied = await app.request(at, { as: 'books', headers: { 'if-match': submission.etag }, body: { values: {} } })
    expect([emptied.status, ((await emptied.json()) as { errors: unknown }).errors]).toEqual([422, [expect.objectContaining({ field: 'co_ppm', message: '"CO (ppm)" needs an answer' })]])
  })

  it('keeps the photos and the signature given for a question, and takes no other file', async () => {
    const template = await made('form_templates', { name: 'Meter swap' })
    await made('form_questions', { template_id: template.id, position: 1, label: 'Old meter', type: 'photo', required: true })
    await made('form_questions', { template_id: template.id, position: 2, label: 'New meter', type: 'photo' })
    await made('form_questions', { template_id: template.id, position: 3, label: 'Customer', type: 'signature' })
    await publish(template)
    const { body: { version } } = await form('meter-swap', 'books')
    const upload = (question: string, as?: Person, bytes: BodyInit = png, type = 'image/png') => uploadTo('meter-swap', { question, version, bytes, type, ...(as && { as }) })
    expect((await upload('old_meter')).status).toBe(401)
    // Someone who may not fill it in learns nothing of what it asks
    for (const question of ['old_meter', 'colour']) expect((await upload(question, 'kim')).status).toBe(404)
    expect((await upload('colour', 'books')).status).toBe(400)
    expect((await app.request('/api/forms/meter-swap:other:upload?field=old_meter&name=a.png', { as: 'books', raw: png, type: 'image/png' })).status).toBe(404)
    expect((await upload('old_meter', 'books', 'words', 'text/plain')).status).toBe(415)
    const old = await upload('old_meter', 'books')
    expect(old).toMatchObject({ status: 201, body: { file: { name: 'meter.png', type: 'image/png' } } })
    const signed = await upload('customer', 'books')

    const wrong = await send('meter-swap', { version, values: { old_meter: old.body.value, new_meter: old.body.value } }, 'books')
    expect([wrong.status, wrong.body.errors]).toEqual([422, [expect.objectContaining({ field: 'new_meter', message: 'Not a file uploaded for this; upload it first' })]])
    expect((await send('meter-swap', { version, values: { old_meter: 'private:main/other.png?name=other.png&size=1' } }, 'books')).status).toBe(422)
    expect((await send('meter-swap', { version, values: { old_meter: old.body.value, customer: signed.body.value } }, 'books')).status).toBe(204)

    const { body: { items: [kept] } } = await books(`form_submissions?filter=${encodeURIComponent(`template_id = ${template.id}`)}`)
    expect(kept).toMatchObject({ has_files: true, search_text: '' })
    const { body: { items: files } } = await books(`form_answers?filter=${encodeURIComponent(`submission_id = ${kept.id}`)}&order_by=position`)
    expect(files).toEqual([
      expect.objectContaining({ label: 'Old meter', answer: 'meter.png', file: expect.objectContaining({ name: 'meter.png', type: 'image/png', url: expect.any(String) }) }),
      expect.objectContaining({ label: 'Customer', file: expect.objectContaining({ url: expect.any(String) }) }),
    ])
    expect((await books(`form_templates/${template.id}`, { access: 'public' }, 'PATCH')).body.errors).toEqual([expect.objectContaining({ field: 'access', message: expect.stringContaining('"Old meter" asks for one') })])

    // Its files go with it: each is set down to be deleted, beside what its upload set down
    const setDown = async () => (await readdir(path.join(uploads, '.cleanup'))).length
    const photos = { old_meter: (await upload('old_meter', 'books')).body.value, new_meter: (await upload('new_meter', 'books')).body.value }
    expect((await send('meter-swap', { version, values: photos }, 'books')).status).toBe(204)
    const { body: { items: [unsigned] } } = await books(`form_submissions?filter=${encodeURIComponent(`template_id = ${template.id}`)}&order_by=id desc`)
    const before = await setDown()
    expect((await books(`form_submissions/${unsigned.id}`, undefined, 'DELETE')).status).toBe(204)
    expect(await setDown()).toBe(before + 2)
    // One that was signed stays, with its files
    expect((await books(`form_submissions/${kept.id}`, undefined, 'DELETE')).status).toBe(403)
    expect(await setDown()).toBe(before + 2)
  })

  it('takes a file only from who uploaded it, for the form it was uploaded to', async () => {
    for (const name of ['Boiler', 'Radiator']) {
      const template = await made('form_templates', { name })
      await made('form_questions', { template_id: template.id, position: 1, label: 'Photo', type: 'photo' })
      await publish(template)
    }
    const { body: { version } } = await form('boiler', 'tim')
    const { body: { value: photo } } = await uploadTo('boiler', { question: 'photo', version, as: 'tim' })
    const notUploaded = { status: 422, body: { errors: [{ field: 'photo', message: 'Not a file uploaded for this; upload it first' }] } }
    expect(await send('boiler', { version, values: { photo } }, 'root')).toMatchObject(notUploaded)
    expect(await send('radiator', { values: { photo } }, 'tim')).toMatchObject(notUploaded)
    expect((await send('boiler', { version, values: { photo } }, 'tim')).status).toBe(204)
  })

  it('never asks a visitor for a file, also when it is published and opened to anyone at once', async () => {
    const open = await made('form_templates', { name: 'Open', access: 'public' })
    await made('form_questions', { template_id: open.id, position: 1, label: 'Photo', type: 'photo' })
    expect((await publish(open)).body.detail).toContain('"Photo" asks for one')
    await app.database.exec(`insert into forms.versions (organization_id, template_id, number, questions) values ('main', ${open.id}, 1, '[]')`)
    expect((await uploadTo('open', { question: 'photo' })).status).toBe(403)

    const closed = await made('form_templates', { name: 'Closed' })
    const publishing = await app.database.db.startTransaction().execute()
    await sql`select from forms.templates where id = ${closed.id} for update`.execute(publishing)
    const opening = books(`form_templates/${closed.id}`, { access: 'public' }, 'PATCH')
    const waiting = async () => (await sql`select from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(app.database.db)).rows.length
    await vi.waitUntil(waiting, { timeout: 5000 })
    await sql`insert into forms.versions (organization_id, template_id, number, questions) values ('main', ${closed.id}, 1, '[{"key":"photo","label":"Photo","type":"photo","required":false}]')`.execute(publishing)
    await publishing.commit().execute()
    expect((await opening).body.errors).toEqual([expect.objectContaining({ field: 'access', message: expect.stringContaining('"Photo" asks for one') })])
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
    expect((await (await app.as('tim'))('form_submissions')).body.items).toEqual([])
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

  it('asks its questions in the order they are put in by hand', async () => {
    const template = await made('form_templates', { name: 'Ordered' })
    const ids: string[] = []
    for (const [index, label] of ['One', 'Two', 'Three'].entries()) ids.push((await made('form_questions', { template_id: template.id, position: index + 1, label, type: 'text' })).id)
    const moved = await books(':batchWrite', { ops: [{ op: 'reorder', resource: 'form_questions', field: 'position', keys: [ids[2], ids[0], ids[1]], etags: Object.fromEntries(ids.map((id) => [id, '*'])) }] })
    expect(moved.status, JSON.stringify(moved.body)).toBe(200)
    await publish(template)
    expect((await form('ordered', 'books')).body.fields).toEqual(['three', 'one', 'two'])
  })

  it('asks a question under its heading and only after the answers it is for', async () => {
    const template = await made('form_templates', { name: 'Boiler check' })
    const question = (position: number, body: object) => ({ template_id: template.id, position, ...body })
    const safe = await made('form_questions', question(1, { label: 'Left safe', type: 'yes_no', required: true }))
    const unsafe = await made('form_questions', question(2, { label: 'Left unsafe', type: 'section', shown_if_id: safe.id, shown_answers: 'Maybe' }))
    await made('form_questions', question(3, { label: 'Why', type: 'text', required: true }))
    const more = (body: object) => books('form_questions', question(4, { label: 'More', ...body }))
    const refused = async (body: object) => (await more(body)).body.errors
    expect(await refused({ shown_answers: 'Yes' })).toEqual([expect.objectContaining({ field: 'shown_if_id' })])
    expect(await refused({ shown_if_id: safe.id })).toEqual([expect.objectContaining({ field: 'shown_answers' })])
    expect(await refused({ type: 'section', required: true })).toEqual([expect.objectContaining({ field: 'required' })])
    const elsewhere = await made('form_questions', { template_id: (await made('form_templates', { name: 'Elsewhere' })).id, position: 1, label: 'Safe', type: 'yes_no' })
    expect((await more({ shown_if_id: elsewhere.id, shown_answers: 'Yes' })).status).toBe(409)

    expect((await publish(template)).body.detail).toContain('"Left unsafe" shows only for some answers, and "Maybe" is no answer to "Left safe"')
    expect((await books(`form_questions/${unsafe.id}`, { shown_answers: 'No' }, 'PATCH')).status).toBe(200)
    const never = await made('form_questions', question(4, { label: 'Signed off', type: 'text', shown_if_id: safe.id, shown_answers: 'Yes' }))
    expect((await publish(template)).body.detail).toContain('"Signed off" never shows')
    expect((await books(`form_questions/${never.id}`, undefined, 'DELETE')).status).toBe(204)
    expect((await publish(template)).status).toBe(201)
    expect((await books(`form_questions/${safe.id}`, undefined, 'DELETE')).status).toBe(409)

    const { body: { fields, view, version, answersByQuestion } } = await form('boiler-check', 'books')
    expect([fields, answersByQuestion]).toEqual([['left_safe', 'why'], true])
    expect(view.createPage.children[1]).toMatchObject({ type: 'Show', props: { when: '@form.left_safe = false' }, children: [{ type: 'Section', props: { title: 'Left unsafe' } }] })
    const answer = async (values: object) => {
      const { status, body } = await send('boiler-check', { version, values }, 'books')
      return [status, ...(body?.errors ?? []).map(({ field }: { field: string }) => field)]
    }
    expect(await answer({ left_safe: false })).toEqual([422, 'why'])
    expect(await answer({ left_safe: true, why: 'Gas leak' })).toEqual([422, 'why'])
    expect(await answer({ left_safe: true, why: null })).toEqual([204])
    expect(await answer({ left_safe: false, why: 'Gas leak' })).toEqual([204])
  })

  it('tells nothing of a form of another organization', async () => {
    await app.database.exec(`insert into forms.templates (id, organization_id, slug, name, thanks) values (900, 'other', 'theirs', 'Theirs', 'Thanks')`)
    await app.database.exec(`insert into forms.questions (organization_id, template_id, position, key, label, type) values ('other', 900, 1, 'name', 'Name', 'text')`)
    for (const id of [900, 901]) expect((await books('form_versions', { template_id: id })).body.detail).toContain('There is no such form')
    await app.database.exec(`insert into forms.versions (organization_id, template_id, number, questions) values ('other', 900, 1, '[{"key":"photo","label":"Photo","type":"photo","required":false}]')`)
    expect((await form('theirs', 'books')).status).toBe(404)
    expect((await send('theirs', { values: {} }, 'books')).status).toBe(404)
    expect((await uploadTo('theirs', { question: 'photo', as: 'books' })).status).toBe(404)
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

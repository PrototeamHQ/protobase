import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

type Served = Awaited<ReturnType<typeof serve>>
type Person = 'books' | 'kim' | 'tim' | 'ann' | 'bob' | 'root'

// The technician fills in forms and reads those sent, without the right to change one; the clerk only fills them in
const roles = {
  ...rolesWithoutCompanies,
  technician: ['form_submissions.read', 'form_submissions.create', 'form_answers.read', 'form_templates.read', 'form_versions.read', 'form_links.read'],
  clerk: ['form_submissions.create'],
  // Reads the forms filled in, without their photos and signatures
  // Of the drafts only Ann's, so Bob, who has the same role, reads none of his own
  customer: [{ 'form_submissions.read': { filter: 'status = "submitted" OR submitted_by = "ann"' } }, 'form_submissions.create'],
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52])

describe.skipIf(!(await postgresTemplateReady('empty')))('a form finished later', () => {
  let app: Served
  let uploads: string
  let books: Awaited<ReturnType<Served['as']>>
  let tim: Awaited<ReturnType<Served['as']>>
  beforeAll(async () => {
    uploads = await mkdtemp(path.join(tmpdir(), 'protobase-form-drafts-'))
    vi.stubEnv('PROTOBASE_FILES_PRIVATE', `file://${uploads}`)
    app = await serve('forms()', roles)
    books = await app.as('books')
    tim = await app.as('tim')
    for (const [name, questions] of Object.entries({
      'CO reading': [{ label: 'CO (ppm)', type: 'number', required: true }, { label: 'Meter', type: 'photo' }],
      'Sign off': [{ label: 'Notes', type: 'text' }, { label: 'Customer', type: 'signature' }],
    })) {
      const template = await made('form_templates', { name })
      for (const [index, question] of questions.entries()) await made('form_questions', { template_id: template.id, position: index + 1, ...question })
      expect((await books(`form_templates/${template.id}:create`, { action: 'publish' })).status).toBe(201)
    }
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
  const ask = async (address: string, as: Person, { body, etag }: { body?: object; etag?: string } = {}) => {
    const response = await app.request(`/api/forms${address}`, { as, ...(body && { body }), ...(etag && { headers: { 'if-match': etag } }) })
    return { status: response.status, body: response.status === 204 ? undefined : await response.json() }
  }
  const uploading = (name: string, question: string, as: Person, submission?: string) =>
    app.request(`/api/forms/${name}:upload?field=${question}&name=${question}.png${submission === undefined ? '' : `&submission=${submission}`}`, { as, raw: png, type: 'image/png' })
  const upload = async (...asked: Parameters<typeof uploading>) => (await (await uploading(...asked)).json()).value as string
  const opened = async (name: string, key: string, as: Person) => (await ask(`/${name}?submission=${key}`, as)).body
  const sent = async (key: string) => (await books(`form_submissions/${key}`)).body

  it('waits for who began it, unseen by others, and is sent once it is finished', async () => {
    const begun = await ask('/co-reading', 'tim', { body: { values: { meter: await upload('co-reading', 'meter', 'tim') }, draft: true } })
    expect(begun).toMatchObject({ status: 200, body: { submission: expect.any(String) } })
    const key = begun.body.submission

    expect((await ask('', 'tim')).body.forms[0]).toEqual({ name: 'co-reading', title: 'CO reading', draft: { key, savedAt: expect.any(String) } })
    expect((await ask('', 'books')).body.forms.filter(({ draft }: { draft?: object }) => draft)).toEqual([])
    expect((await books(`form_submissions/${key}`)).status).toBe(404)
    expect((await books('form_submissions')).body.items).toEqual([])
    expect((await ask(`/co-reading?submission=${key}`, 'books')).status).toBe(404)
    expect((await ask(`/sign-off?submission=${key}`, 'tim')).status).toBe(404)

    const form = await opened('co-reading', key, 'tim')
    expect(form).toMatchObject({ drafts: true, submission: { key, draft: true, answers: { meter: { name: 'meter.png', url: expect.any(String) } } } })
    expect((await app.request(form.submission.answers.meter.url, { as: 'tim' })).status).toBe(200)

    const { submission: { etag, answers: { meter: { uri } } } } = form
    const open = await ask(`/co-reading?submission=${key}`, 'tim', { etag, body: { values: { meter: uri } } })
    expect([open.status, open.body.errors]).toEqual([422, [expect.objectContaining({ field: 'co_ppm', message: '"CO (ppm)" needs an answer' })]])
    expect((await ask(`/co-reading?submission=${key}`, 'tim', { etag: '"old"', body: { values: { co_ppm: '3' } } })).status).toBe(412)
    expect((await ask(`/co-reading?submission=${key}`, 'tim', { etag, body: { values: { co_ppm: '3.5', meter: uri } } })).status).toBe(204)

    expect(await sent(key)).toMatchObject({ status: 'submitted', locked: false, submitted_by: 'tim', submitted_at: expect.any(String), has_files: true })
    const answers = await books(`form_answers?filter=${encodeURIComponent(`submission_id = ${key}`)}&order_by=position`)
    expect(answers.body.items.map(({ answer, submitted_at }: { answer: string; submitted_at: unknown }) => [answer, typeof submitted_at])).toEqual([['3.5', 'string'], ['meter.png', 'string']])
    expect((await ask('', 'tim')).body.forms.filter(({ draft }: { draft?: object }) => draft)).toEqual([])
  })

  it('is changed after it was sent by who may change forms alone, and loses the files it no longer has', async () => {
    expect((await ask('/co-reading', 'tim', { body: { values: { co_ppm: '3', meter: await upload('co-reading', 'meter', 'tim') } } })).status).toBe(204)
    const { body: { items: [{ id: key }] } } = await books('form_submissions?order_by=id desc')
    expect((await ask(`/co-reading?submission=${key}`, 'tim')).status).toBe(403)
    // No other update changes it, for nobody: it would ask for no version and say nothing of a photo it drops
    for (const as of [tim, books, await app.as('root')]) for (const change of [{ answers: { co_ppm: '1' } }, { status: 'draft' }]) expect((await as(`form_submissions/${key}`, change, 'PATCH')).body.errors).toEqual([expect.objectContaining({ code: 'read-only' })])
    expect(await sent(key)).toMatchObject({ status: 'submitted', answers: { co_ppm: '3' }, has_files: true })

    const { submission: { etag, draft } } = await opened('co-reading', key, 'books')
    expect(draft).toBe(false)
    const again = await ask(`/co-reading?submission=${key}`, 'books', { etag, body: { values: { co_ppm: '4' }, draft: true } })
    expect([again.status, again.body.detail]).toEqual([422, expect.stringContaining('A form that was sent is no draft again')])
    const before = (await readdir(path.join(uploads, '.cleanup'))).length
    expect((await ask(`/co-reading?submission=${key}`, 'books', { etag, body: { values: { co_ppm: '4' } } })).status).toBe(204)
    expect(await sent(key)).toMatchObject({ answers: { co_ppm: '4' }, submitted_by: 'tim', has_files: false })
    expect((await readdir(path.join(uploads, '.cleanup'))).length).toBe(before + 1)
    const history = await books(`form_submissions/${key}:history`)
    expect(history.status, JSON.stringify(history.body)).toBe(200)
  })

  it('stays as it was sent once it is signed', async () => {
    const begun = await ask('/sign-off', 'tim', { body: { values: { customer: await upload('sign-off', 'customer', 'tim') }, draft: true } })
    const key = begun.body.submission
    const { submission } = await opened('sign-off', key, 'tim')
    expect((await ask(`/sign-off?submission=${key}`, 'tim', { etag: submission.etag, body: { values: { notes: 'Done', customer: submission.answers.customer.uri } } })).status).toBe(204)
    expect(await sent(key)).toMatchObject({ locked: true })
    expect((await ask(`/sign-off?submission=${key}`, 'books')).status).toBe(403)
    expect((await books(`form_submissions/${key}`, { answers: { notes: 'Other' } }, 'PATCH')).status).toBe(400)
    // Nor is it deleted, also by who may do everything
    for (const as of [books, await app.as('root')]) expect((await as(`form_submissions/${key}`, undefined, 'DELETE')).status).toBe(403)
    expect(await sent(key)).toMatchObject({ locked: true })

    // Without the signature it may leave open, it is changed as any other
    expect((await ask('/sign-off', 'tim', { body: { values: { notes: 'No one home' } } })).status).toBe(204)
    const { body: { items: [unsigned] } } = await books('form_submissions?order_by=id desc')
    expect(unsigned).toMatchObject({ locked: false, status: 'submitted' })
  })

  it('is sent on its form alone, and gives its files up when it is thrown away', async () => {
    const { body: { submission: key } } = await ask('/co-reading', 'tim', { body: { values: { co_ppm: '3', meter: await upload('co-reading', 'meter', 'tim') }, draft: true } })
    expect((await tim(`form_submissions/${key}`, { status: 'submitted' }, 'PATCH')).body.errors).toEqual([expect.objectContaining({ code: 'read-only' })])
    expect((await opened('co-reading', key, 'tim')).submission.draft).toBe(true)
    const setDown = async () => (await readdir(path.join(uploads, '.cleanup'))).length
    const before = await setDown()
    expect((await tim(`form_submissions/${key}`, undefined, 'DELETE')).status).toBe(204)
    expect(await setDown()).toBe(before + 1)
  })

  it('is neither saved nor listed for who reads no draft, not even their own', async () => {
    const memo = await made('form_templates', { name: 'Memo' })
    await made('form_questions', { template_id: memo.id, position: 1, label: 'Notes', type: 'text' })
    expect((await books(`form_templates/${memo.id}:create`, { action: 'publish' })).status).toBe(201)
    const form = await ask('/memo', 'bob')
    expect((await ask('/memo', 'ann')).body.drafts).toBe(true)
    expect([form.status, form.body.drafts ?? false]).toEqual([200, false])
    expect((await ask('/memo', 'bob', { body: { values: {}, draft: true } })).status).toBe(403)
    // One saved before their role lost it is not listed either, as it would not open
    await app.database.exec(`insert into forms.submissions (organization_id, template_id, version_id, title, answers, status, submitted_by, submitted_at) select 'main', template_id, v.id, 'Memo', '{}', 'draft', 'bob', null from forms.versions v join forms.templates t on t.id = v.template_id where t.slug = 'memo'`)
    expect((await ask('', 'bob')).body.forms.filter(({ draft }: { draft?: object }) => draft)).toEqual([])
    expect((await ask('/memo', 'bob', { body: { values: { notes: 'Sent at once' } } })).status).toBe(204)
  })

  it('is offered only to who can read all of it back', async () => {
    const notes = await made('form_templates', { name: 'Notes' })
    await made('form_questions', { template_id: notes.id, position: 1, label: 'Notes', type: 'text' })
    expect((await books(`form_templates/${notes.id}:create`, { action: 'publish' })).status).toBe(201)
    // The forms with a photo or a signature, which she may not read, and one without
    for (const [name, may] of [['co-reading', false], ['sign-off', false], ['notes', true]] as const) {
      const form = await ask(`/${name}`, 'ann')
      expect([form.status, form.body.drafts ?? false], name).toEqual([200, may])
      expect((await ask(`/${name}`, 'ann', { body: { values: {}, draft: true } })).status, name).toBe(may ? 200 : 403)
    }
  })

  it('is saved by one of two who opened it at once', async () => {
    expect((await ask('/sign-off', 'tim', { body: { values: { notes: 'First' } } })).status).toBe(204)
    const { body: { items: [{ id: key }] } } = await books('form_submissions?order_by=id desc')
    const [one, other] = [await opened('sign-off', key, 'books'), await opened('sign-off', key, 'root')]
    const save = (as: Person, etag: string, notes: string) => ask(`/sign-off?submission=${key}`, as, { etag, body: { values: { notes } } })
    expect((await save('root', other.submission.etag, 'Second')).status).toBe(204)
    expect((await save('books', one.submission.etag, 'Third')).status).toBe(412)
    expect(await sent(key)).toMatchObject({ answers: { notes: 'Second' } })
  })

  it('is saved only over the version it was opened as', async () => {
    const { body: { submission: key } } = await ask('/sign-off', 'tim', { body: { values: { notes: 'Mine' }, draft: true } })
    const save = (etag?: string) => ask(`/sign-off?submission=${key}`, 'tim', { ...(etag && { etag }), body: { values: {}, draft: true } })
    for (const etag of [undefined, '*', '"old", *']) expect((await save(etag)).status, etag).toBe(428)
    expect((await opened('sign-off', key, 'tim')).submission.answers).toEqual({ notes: 'Mine' })
  })

  it('opens with the answers and the files of one version, whatever is saved meanwhile', async () => {
    const { body: { submission: key } } = await ask('/co-reading', 'tim', { body: { values: { meter: await upload('co-reading', 'meter', 'tim') }, draft: true } })
    const { submission: { answers: { meter: { uri } } } } = await opened('co-reading', key, 'tim')
    // Saved over and over, which writes each answer as a new row, while the form is opened
    const saving = (async () => {
      for (let turn = 1; turn <= 60; turn++) await app.database.exec(`update forms.submissions set answers = answers || '{"co_ppm":"${turn}"}', updated_at = clock_timestamp() where id = ${key}`)
    })()
    const all = await Promise.all(Array.from({ length: 10 }, () => opened('co-reading', key, 'tim')))
    await saving
    for (const { submission } of all) expect(submission.answers.meter).toMatchObject({ uri, url: expect.any(String) })
  })

  it('keeps the answers and the photos of a draft from everybody else', async () => {
    const { body: { submission: key } } = await ask('/co-reading', 'tim', { body: { values: { co_ppm: '9', meter: await upload('co-reading', 'meter', 'tim') }, draft: true } })
    const { submission: { answers: { meter } } } = await opened('co-reading', key, 'tim')
    const rows = async (as: typeof books) => (await as(`form_answers?filter=${encodeURIComponent(`submission_id = ${key}`)}`)).body.items
    const mine = await rows(tim)
    expect(mine).toHaveLength(2)
    expect(await rows(books)).toEqual([])
    for (const { id } of mine) expect((await books(`form_answers/${id}`)).status).toBe(404)
    // The photo opens by its link, which only who reads the answer is given
    expect((await app.request(meter.url, { as: 'tim' })).status).toBe(200)
    expect((await app.request(meter.url.split('?')[0], { as: 'books' })).status).not.toBe(200)
  })

  it('tells who reads it once it is sent nothing of what was thrown away before', async () => {
    const { body: { submission: key } } = await ask('/sign-off', 'tim', { body: { values: { notes: 'Customer was rude' }, draft: true } })
    const { submission: { etag } } = await opened('sign-off', key, 'tim')
    expect((await ask(`/sign-off?submission=${key}`, 'tim', { etag, body: { values: { notes: 'Done' } } })).status).toBe(204)
    const corrected = await opened('sign-off', key, 'books')
    expect((await ask(`/sign-off?submission=${key}`, 'books', { etag: corrected.submission.etag, body: { values: { notes: 'Done twice' } } })).status).toBe(204)
    // What its history is made of
    const { rows } = await sql<{ change: string }>`select to_jsonb(o)::text as change from changes.outbox o where resource = 'form_submissions' and new ->> 'id' = ${key}`.execute(app.database.db)
    expect(rows).toHaveLength(3)
    for (const { change } of rows) for (const words of ['rude', 'Done']) expect(change).not.toContain(words)
  })

  it('loses a file its question no longer holds, also when a text names it', async () => {
    const { body: { submission: key } } = await ask('/sign-off', 'tim', { body: { values: { customer: await upload('sign-off', 'customer', 'tim') }, draft: true } })
    const { submission: { etag, answers: { customer: { uri } } } } = await opened('sign-off', key, 'tim')
    const setDown = async () => (await readdir(path.join(uploads, '.cleanup'))).length
    const before = await setDown()
    expect((await ask(`/sign-off?submission=${key}`, 'tim', { etag, body: { values: { notes: uri }, draft: true } })).status).toBe(200)
    expect(await setDown()).toBe(before + 1)
  })

  it('tells nobody else that it is there, and still opens once its form is archived', async () => {
    const { body: { submission: key } } = await ask('/co-reading', 'tim', { body: { values: {}, draft: true } })
    const answer = async (submission: string, as?: Person) => {
      const response = await app.request(`/api/forms/co-reading?submission=${submission}`, { ...(as && { as }) })
      return { status: response.status, detail: (await response.json()).detail }
    }
    for (const as of [undefined, 'kim', 'books'] as const) expect(await answer(key, as)).toEqual(await answer('999999', as))
    expect((await answer(key)).status).toBe(401)
    const save = (submission: string) => ask(`/co-reading?submission=${submission}`, 'books', { etag: '*', body: { values: {} } })
    expect((await save(key)).body.detail).toBe((await save('999999')).body.detail)

    const { body: { items: [template] } } = await books(`form_templates?filter=${encodeURIComponent('slug = "co-reading"')}`)
    expect((await books(`form_templates/${template.id}`, { archived: true }, 'PATCH')).status).toBe(200)
    expect((await ask('/co-reading', 'tim')).status).toBe(404)
    expect((await answer(key, 'tim')).status).toBe(200)

    // A photo is still added to it, by who began it alone
    expect((await uploading('co-reading', 'meter', 'tim')).status).toBe(404)
    for (const as of ['kim', 'books'] as const) expect((await uploading('co-reading', 'meter', as, key)).status).toBe(404)
    const { submission: { etag } } = await opened('co-reading', key, 'tim')
    const meter = await upload('co-reading', 'meter', 'tim', key)
    expect((await ask(`/co-reading?submission=${key}`, 'tim', { etag, body: { values: { co_ppm: '2', meter } } })).status).toBe(204)
    expect((await uploading('co-reading', 'meter', 'tim', key)).status).toBe(403)
  })

  it('is thrown away by who began it, and kept by nobody who cannot open it again', async () => {
    const { body: { submission: key } } = await ask('/sign-off', 'tim', { body: { values: {}, draft: true } })
    expect((await books(`form_submissions/${key}`, undefined, 'DELETE')).status).toBe(404)
    expect((await tim(`form_submissions/${key}`, undefined, 'DELETE')).status).toBe(204)
    expect((await ask('/sign-off', 'kim')).body).not.toHaveProperty('drafts')
    expect((await ask('/sign-off', 'kim', { body: { values: {}, draft: true } })).status).toBe(403)
  })
})

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { walkTree, type LayoutNode } from '@protobase/layout'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

type Served = Awaited<ReturnType<typeof serve>>

describe.skipIf(!(await postgresTemplateReady('empty')))('the guidance of a form', () => {
  let app: Served
  let books: Awaited<ReturnType<Served['as']>>
  beforeAll(async () => {
    const uploads = await mkdtemp(path.join(tmpdir(), 'protobase-form-guidance-'))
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
  const upload = async (bytes: string, type: string) => {
    const response = await app.request('/api/v1/form_guidance:upload?field=document&name=CO%20steps.pdf', { as: 'books', raw: bytes, type })
    return { status: response.status, body: await response.json() }
  }
  const publish = ({ id }: { id: string }) => books(`form_templates/${id}:create`, { action: 'publish' })
  // The links under the questions, as whoever opens the form gets them
  const linksOf = async (name: string, as?: 'books') => {
    const response = await app.request(`/api/forms/${name}`, { ...(as && { as }) })
    const links: Array<{ href: string }> = []
    walkTree((await response.json()).view.createPage as LayoutNode, (node) => void (!node.custom && node.type === 'Link' && links.push(node.props as { href: string })))
    return links
  }

  it('is checked when the form is published, and keeps its PDF as it was then', async () => {
    const template = await made('form_templates', { name: 'CO check', access: 'public' })
    const ppm = await made('form_questions', { template_id: template.id, position: 1, label: 'CO (ppm)', type: 'number' })
    const guidance = { template_id: template.id, question_id: ppm.id, message: 'Measure again' }
    const refused = async (body: object) => (await books('form_guidance', { ...guidance, ...body })).body.errors.map(({ field }: { field: string }) => field)
    expect(await refused({})).toEqual(['above'])
    expect(await refused({ above: '4', below: '9' })).toEqual(['below'])
    for (const phone of ['the boss', '1--', '+1 (-)', '12']) expect(await refused({ above: '9', phone }), phone).toEqual(['phone'])
    // They differ in their last digit alone
    expect(await refused({ above: '10000000000.000001', below: '10000000000.000002' })).toEqual(['below'])
    expect((await upload('words', 'text/plain')).status).toBe(415)

    const pdf = await upload('%PDF-1.4 steps', 'application/pdf')
    const made9 = await made('form_guidance', { ...guidance, above: '9', document: pdf.body.value, phone: '+31 20 123 4567', phone_label: 'On call' })
    const wrong = await made('form_guidance', { ...guidance, answers: 'Yes' })
    expect((await publish(template)).body.detail).toContain('The guidance of "CO (ppm)" shows for some answers')
    expect((await books(`form_guidance/${wrong.id}`, undefined, 'DELETE')).status).toBe(204)
    expect((await publish(template)).status).toBe(201)

    // The published form is as it was, also for a visitor, once its author takes the guidance away
    expect((await books(`form_guidance/${made9.id}`, undefined, 'DELETE')).status).toBe(204)
    expect(await linksOf('co-check', 'books')).toHaveLength(2)
    const [steps, call] = await linksOf('co-check')
    expect(steps).toMatchObject({ newTab: true })
    expect(call).toMatchObject({ href: 'tel:+31201234567' })
    const opened = await app.request(steps!.href, {})
    expect([opened.status, await opened.text()]).toEqual([200, '%PDF-1.4 steps'])

    expect((await publish(template)).status).toBe(201)
    expect(await linksOf('co-check')).toEqual([])
  })

  it('is published with its question or not at all, when that is deleted meanwhile', async () => {
    const template = await made('form_templates', { name: 'Boiler check' })
    await made('form_questions', { template_id: template.id, position: 1, label: 'Notes', type: 'text' })
    const ppm = await made('form_questions', { template_id: template.id, position: 2, label: 'CO (ppm)', type: 'number' })
    await made('form_guidance', { template_id: template.id, question_id: ppm.id, above: '9', message: 'Measure again' })
    const { db } = app.database
    // Publishing waits for the guidance, and the question is gone once it may read it
    const publishing = await db.transaction().execute(async (trx) => {
      await sql`lock table forms.guidance in access exclusive mode`.execute(trx)
      const answer = publish(template)
      await expect.poll(async () => (await sql`select from pg_locks where relation = 'forms.guidance'::regclass and not granted`.execute(db)).rows.length, { interval: 20, timeout: 5000 }).toBe(1)
      await sql`delete from forms.questions where id = ${ppm.id}`.execute(trx)
      return { answer }
    })
    expect((await publishing.answer).status).toBe(201)
    const { rows } = await sql<{ questions: Array<{ label: string }> }>`select questions from forms.versions where template_id = ${template.id}`.execute(db)
    expect(rows.map(({ questions }) => questions.map(({ label }) => label))).toEqual([['Notes']])
  })

  it('goes with its question', async () => {
    const template = await made('form_templates', { name: 'Leak check' })
    const leak = await made('form_questions', { template_id: template.id, position: 1, label: 'Leak', type: 'yes_no' })
    const other = await made('form_templates', { name: 'Other check' })
    expect((await books('form_guidance', { template_id: other.id, question_id: leak.id, answers: 'Yes', message: 'Shut it off' })).status).toBe(409)
    const guidance = await made('form_guidance', { template_id: template.id, question_id: leak.id, answers: 'Yes', message: 'Shut it off' })
    expect((await books(`form_questions/${leak.id}`, undefined, 'DELETE')).status).toBe(204)
    expect((await books(`form_guidance/${guidance.id}`)).status).toBe(404)
  })
})

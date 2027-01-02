import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'
import { largeTable, seqScansOf } from '../../test-support/query-plans'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

// 20 kinds of form with 500 filled in of each, so a plan that reads a whole table shows. They have 40,000 answers, which
// a trigger writes one form at a time, so more would only take the setup towards its limit.
const seed = `
  ${largeTable('forms.answers', ['organization_id', 'template_id', 'question', 'submission_id', 'text_value', 'choice_value', 'number_value', 'boolean_value'])};
  insert into forms.templates (organization_id, slug, name, thanks) select 'main', 'form-' || g, 'Form ' || g, 'Thanks' from generate_series(1, 20) g;
  insert into forms.versions (organization_id, template_id, number, questions) select 'main', id, 1,
    '[{"key":"co_ppm","label":"CO","type":"number"},{"key":"result","label":"Result","type":"choice","choices":["pass","fail"]},{"key":"safe","label":"Safe","type":"yes_no"},{"key":"serial","label":"Serial","type":"text"}]' from forms.templates;
  insert into forms.submissions (organization_id, template_id, version_id, title, submitted_at, about, answers)
    select 'main', v.template_id, v.id, 'Form', timestamptz '2027-01-01' - g * interval '5 minutes', jsonb_build_array(jsonb_build_object('resource', 'form_questions', 'key', (g / 20 + 1)::text)),
      jsonb_build_object('co_ppm', ((g / 20) % 100)::text, 'result', case when (g / 20) % 50 = 0 then 'fail' else 'pass' end, 'safe', (g / 20) % 50 <> 0, 'serial', md5(g::text))
    from generate_series(1, 10000) g join forms.versions v on v.template_id = 1 + g % 20 order by g;
  insert into forms.questions (organization_id, template_id, position, key, label, type) select 'main', 1 + g % 20, g, 'q' || g, 'Question', 'text' from generate_series(1, 10000) g;
  analyze forms.questions, forms.templates, forms.versions, forms.submissions, forms.answers, forms.links;`

const answered = (question: string, value: string) => `related(id, form_answers.submission_id, (template_id = 4 AND question = "${question}" AND ${value}))`

describe.skipIf(!(await postgresTemplateReady('empty')))('the forms module on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Awaited<ReturnType<typeof app.as>>
  beforeAll(async () => {
    app = await serve(`forms({ about: [{ resource: 'form_questions', label: 'Question' }] })`, rolesWithoutCompanies)
    await app.database.exec(seed)
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  it.each([
    ['one kind', 'template_id = 4', 500],
    ['a number in a range', `template_id = 4 AND ${answered('co_ppm', 'number_value > 97')}`, 10],
    ['a choice', `template_id = 4 AND ${answered('result', 'choice_value = "fail"')}`, 10],
    ['the record they are about', 'related(id, form_links.submission_id, (record_key = "42" AND resource = "form_questions"))', 20],
    ['those not sent yet', 'status = "draft"', 0],
    ['part of a text', `template_id = 4 AND ${answered('serial', 'regex(text_value, "abcd")')}`, undefined],
    ['three answers at once', `template_id = 4 AND ${answered('co_ppm', 'number_value < 1')} AND ${answered('result', 'choice_value = "fail"')} AND ${answered('safe', 'boolean_value = false')}`, 5],
  ])('finds submissions by %s from an index', async (_, filter, found) => {
    app.statements.forget()
    const answer = await books(`form_submissions?filter=${encodeURIComponent(filter)}&order_by=submitted_at desc&count=exact`)
    expect(answer.status, JSON.stringify(answer.body)).toBe(200)
    if (found !== undefined) expect(answer.body.total_size).toBe(found)
    const plans = await app.statements.plansOf('submissions')
    expect(plans.length).toBeGreaterThan(0)
    for (const table of ['submissions', 'answers', 'links', 'questions']) expect(seqScansOf(plans, table)).toEqual([])
  })

  it('opens one that was filled in again from an index', async () => {
    const { body: { items: [{ id }] } } = await books(`form_submissions?filter=${encodeURIComponent('template_id = 4')}&page_size=1`)
    app.statements.forget()
    const response = await app.request(`/api/forms/form-4?submission=${id}`, { as: 'books' })
    expect([response.status, (await response.json()).submission.key]).toEqual([200, String(id)])
    for (const table of ['submissions', 'answers']) expect(seqScansOf(await app.statements.plansOf(table), table)).toEqual([])
    for (const key of ['none', '9'.repeat(30)]) expect((await app.request(`/api/forms/form-4?submission=${key}`, { as: 'books' })).status).toBe(404)
  })

  it.each(['form_templates?order_by=name', 'form_submissions?order_by=submitted_at desc', `form_answers?filter=${encodeURIComponent('submission_id = 7')}&order_by=position`])('opens the list %s', async (list) => {
    expect((await books(list)).status).toBe(200)
  })
})

describe.skipIf(!(await postgresTemplateReady('empty')))('the update that puts forms on records', () => {
  it('keeps what was sent before as it was, beside what is sent about a record', async () => {
    const { db, exec } = await openPostgresDatabase('empty')
    const migrate = async (file: string) => exec(await readFile(path.join(import.meta.dirname, '../../packages/modules/modules/forms/migrations', file), 'utf8'))
    const send = (columns: string, values: string) => exec(`insert into forms.submissions (organization_id, template_id, version_id, title, answers${columns}) values ('main', 1, 1, 'Visit', '{"notes":"Fine"}'${values})`)
    await migrate('001_forms.sql')
    await migrate('002_file_answers.sql')
    await exec(`insert into forms.templates (organization_id, slug, name, thanks) values ('main', 'visit', 'Visit', 'Thanks');
      insert into forms.versions (organization_id, template_id, number, questions) values ('main', 1, 1, '[{"key":"notes","label":"Notes","type":"text"}]')`)
    await send('', '')
    await migrate('003_about_records.sql')
    await send(', about', `, '[{"resource":"jobs","key":"7"}]'`)

    const { rows } = await sql`select s.about, s.has_about, l.resource, l.record_key, (select answer from forms.answers where submission_id = s.id) as answer from forms.submissions s left join forms.links l on l.submission_id = s.id order by s.id`.execute(db)
    expect(rows).toEqual([
      { about: [], has_about: false, resource: null, record_key: null, answer: 'Fine' },
      { about: [{ resource: 'jobs', key: '7' }], has_about: true, resource: 'jobs', record_key: '7', answer: 'Fine' },
    ])
  })

  it('locks those that were signed, and no other, once forms can be finished later', async () => {
    const { db, exec } = await openPostgresDatabase('empty')
    const migrate = async (file: string) => exec(await readFile(path.join(import.meta.dirname, '../../packages/modules/modules/forms/migrations', file), 'utf8'))
    for (const file of ['001_forms.sql', '002_file_answers.sql', '003_about_records.sql']) await migrate(file)
    await exec(`insert into forms.templates (organization_id, slug, name, thanks) values ('main', 'visit', 'Visit', 'Thanks');
      insert into forms.versions (organization_id, template_id, number, questions) values ('main', 1, 1, '[{"key":"notes","label":"Notes","type":"text"},{"key":"customer","label":"Customer","type":"signature"}]');
      insert into forms.submissions (organization_id, template_id, version_id, title, submitted_at, answers) values
        ('main', 1, 1, 'Visit', '2026-12-01', '{"notes":"Fine","customer":{"file":"private:main/a.png?name=a.png","name":"a.png"}}'),
        ('main', 1, 1, 'Visit', '2026-12-02', '{"notes":"customer"}')`)
    await migrate('004_drafts.sql')
    const { rows } = await sql`select status, locked, updated_at = submitted_at as as_sent, (select count(*)::int from forms.answers where submission_id = s.id) as answers from forms.submissions s order by id`.execute(db)
    expect(rows).toEqual([{ status: 'submitted', locked: true, as_sent: true, answers: 2 }, { status: 'submitted', locked: false, as_sent: true, answers: 1 }])
  })
})

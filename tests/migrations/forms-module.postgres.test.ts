import { beforeAll, describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { largeTable, seqScansOf } from '../../test-support/query-plans'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

// 20 kinds of form with 1,000 filled in of each, so a plan that reads a whole table shows. They have 80,000 answers.
const seed = `
  ${largeTable('forms.answers', ['organization_id', 'template_id', 'question', 'submission_id', 'text_value', 'choice_value', 'number_value', 'boolean_value'])};
  insert into forms.templates (organization_id, slug, name, thanks) select 'main', 'form-' || g, 'Form ' || g, 'Thanks' from generate_series(1, 20) g;
  insert into forms.versions (organization_id, template_id, number, questions) select 'main', id, 1,
    '[{"key":"co_ppm","label":"CO","type":"number"},{"key":"result","label":"Result","type":"choice","choices":["pass","fail"]},{"key":"safe","label":"Safe","type":"yes_no"},{"key":"serial","label":"Serial","type":"text"}]' from forms.templates;
  insert into forms.submissions (organization_id, template_id, version_id, title, submitted_at, about, answers)
    select 'main', v.template_id, v.id, 'Form', timestamptz '2027-01-01' - g * interval '5 minutes', jsonb_build_array(jsonb_build_object('resource', 'tags', 'key', (g / 20)::text)),
      jsonb_build_object('co_ppm', ((g / 20) % 100)::text, 'result', case when (g / 20) % 50 = 0 then 'fail' else 'pass' end, 'safe', (g / 20) % 50 <> 0, 'serial', md5(g::text))
    from generate_series(1, 20000) g join forms.versions v on v.template_id = 1 + g % 20 order by g;
  analyze forms.templates, forms.versions, forms.submissions, forms.answers, forms.links;`

const answered = (question: string, value: string) => `related(id, form_answers.submission_id, (template_id = 4 AND question = "${question}" AND ${value}))`

describe.skipIf(!(await postgresTemplateReady('empty')))('the forms module on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Awaited<ReturnType<typeof app.as>>
  beforeAll(async () => {
    app = await serve('forms()', rolesWithoutCompanies)
    await app.database.exec(seed)
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  it.each([
    ['one kind', 'template_id = 4', 1000],
    ['a number in a range', `template_id = 4 AND ${answered('co_ppm', 'number_value > 97')}`, 20],
    ['a choice', `template_id = 4 AND ${answered('result', 'choice_value = "fail"')}`, 20],
    ['the record they are about', 'related(id, form_links.submission_id, (record_key = "42" AND resource = "tags"))', 20],
    ['those not sent yet', 'status = "draft"', 0],
    ['part of a text', `template_id = 4 AND ${answered('serial', 'regex(text_value, "abcd")')}`, undefined],
    ['three answers at once', `template_id = 4 AND ${answered('co_ppm', 'number_value < 1')} AND ${answered('result', 'choice_value = "fail"')} AND ${answered('safe', 'boolean_value = false')}`, 10],
  ])('finds submissions by %s from an index', async (_, filter, found) => {
    app.statements.forget()
    const answer = await books(`form_submissions?filter=${encodeURIComponent(filter)}&order_by=submitted_at desc&count=exact`)
    expect(answer.status, JSON.stringify(answer.body)).toBe(200)
    if (found !== undefined) expect(answer.body.total_size).toBe(found)
    const plans = await app.statements.plansOf('submissions')
    expect(plans.length).toBeGreaterThan(0)
    for (const table of ['submissions', 'answers', 'links']) expect(seqScansOf(plans, table)).toEqual([])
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

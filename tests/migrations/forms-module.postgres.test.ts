import { beforeAll, describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { seqScansOf } from '../../test-support/query-plans'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

// 20 kinds of form with 1,000 filled in of each, so a plan that reads a whole table shows.
const seed = `
  insert into forms.templates (organization_id, slug, name) select 'main', 'form-' || g, 'Form ' || g from generate_series(1, 20) g;
  insert into forms.versions (organization_id, template_id, number, status, questions, published_at) select 'main', id, 1, 'published', '[]', now() from forms.templates;
  insert into forms.submissions (organization_id, template_id, version_id, submitted_at, search_text)
    select 'main', v.template_id, v.id, timestamptz '2027-01-01' - g * interval '5 minutes', 'serial ' || md5(g::text) from generate_series(1, 20000) g join forms.versions v on v.template_id = 1 + g % 20 order by g;
  insert into forms.answers (organization_id, submission_id, template_id, question, number_value) select 'main', id, template_id, 'co_ppm', (id / 20) % 100 from forms.submissions;
  insert into forms.answers (organization_id, submission_id, template_id, question, choice_value) select 'main', id, template_id, 'result', case when (id / 20) % 50 = 0 then 'fail' else 'pass' end from forms.submissions;
  insert into forms.answers (organization_id, submission_id, template_id, question, boolean_value) select 'main', id, template_id, 'safe', (id / 20) % 50 <> 0 from forms.submissions;
  insert into forms.answers (organization_id, submission_id, template_id, question, text_value) select 'main', id, template_id, 'serial', md5(id::text) from forms.submissions;
  analyze forms.templates, forms.versions, forms.submissions, forms.answers;`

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
    ['part of a text', `template_id = 4 AND ${answered('serial', 'regex(text_value, "abcd")')}`, undefined],
    ['three answers at once', `template_id = 4 AND ${answered('co_ppm', 'number_value < 1')} AND ${answered('result', 'choice_value = "fail"')} AND ${answered('safe', 'boolean_value = false')}`, 10],
  ])('finds submissions by %s from an index', async (_, filter, found) => {
    app.statements.forget()
    const answer = await books(`form_submissions?filter=${encodeURIComponent(filter)}&order_by=submitted_at desc&count=exact`)
    expect(answer.status, JSON.stringify(answer.body)).toBe(200)
    if (found !== undefined) expect(answer.body.total_size).toBe(found)
    const plans = await app.statements.plansOf('submissions')
    expect(plans.length).toBeGreaterThan(0)
    for (const table of ['submissions', 'answers']) expect(seqScansOf(plans, table)).toEqual([])
  })
})

import { sql } from 'kysely'
import { f, FieldIssue, resource } from '@protobase/schema'
import { choicesIn } from '../../form/choices'
import { publicProblem } from '../../form/public-problem'
import { guidanceOf, type WrittenGuidance } from '../../form/guidance'
import type { Question, QuestionType } from '../../form/question'
import { neverShown, shownWhen } from '../../form/shown-when'

type QuestionRow = { id: string; key: string; label: string; help: string | null; type: QuestionType; required: boolean; choices: string | null; shown_if_id: string | null; shown_answers: string | null; guidance: WrittenGuidance[] }

const published = ({ key, label, help, type, required, choices }: QuestionRow): Question => ({
  key, label, type, required, ...(help && { help }), ...(choices && { choices: choicesIn(choices) }),
})

// The questions as they are asked, each with the answers it shows for and the guidance for its own
const publishedAll = (rows: readonly QuestionRow[]) => {
  const questions = rows.map((row): Question => {
    const question = published(row)
    return { ...question, ...(row.guidance.length > 0 && { guidance: row.guidance.map((each) => guidanceOf(question, each)) }) }
  })
  const asked = questions.map((question, index): Question => {
    const { shown_if_id, shown_answers } = rows[index]!
    if (shown_if_id === null) return question
    return { ...question, shown_when: shownWhen(question.label, questions[rows.findIndex(({ id }) => id === shown_if_id)], shown_answers ?? '', questions.slice(0, index)) }
  })
  const hidden = neverShown(asked)
  if (hidden) throw new FieldIssue('template_id', `"${hidden.label}" never shows, as it and what it stands under or after want different answers to the same question`)
  return asked
}

/** forms.versions: a template's questions as they were published. Making one publishes it, and it never changes, as its submissions are read by it. Unique: (template_id, number) */
export const formVersions = resource('form_versions')
  .table('forms.versions')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').filterable(),
    number: f.integer().readOnly().sortable(),
    questions: f.json().readOnly(),
    published_by: f.text().readOnly().optional(),
    published_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.template_id, 'read')
  .author((r) => r.published_by)
  .access({ update: () => false, delete: () => false })
  .prepare(async (values, { tenant, trx, servesForm }) => {
    // Locked, so two people publishing at once get a number each
    const { rows: [template] } = await sql<{ access: string; slug: string }>`select access, slug from forms.templates where id = ${values.template_id} and organization_id = ${tenant} for update`.execute(trx)
    if (!template) throw new FieldIssue('template_id', 'There is no such form')
    // One the app got since would open in its place
    if (servesForm(template.slug)) throw new FieldIssue('template_id', `The app has a form of its own at the address "${template.slug}", so give this one another`)
    // Each with its guidance in one statement, which reads one moment: a question deleted in between two would be published without its warning
    const { rows } = await sql<QuestionRow>`
      select id, key, label, help, type, required, choices, shown_if_id, shown_answers, coalesce((
        select jsonb_agg(jsonb_build_object('above', above::text, 'below', below::text, 'answers', g.answers, 'message', message, 'document', document, 'document_label', document_label, 'phone', phone, 'phone_label', phone_label) order by g.id)
        from forms.guidance g where g.question_id = q.id
      ), '[]') as guidance
      from forms.questions q where template_id = ${values.template_id} and organization_id = ${tenant} order by position`.execute(trx)
    if (rows.every(({ type }) => type === 'section')) throw new FieldIssue('template_id', 'Add a question before you publish the form')
    const problem = template.access === 'public' ? publicProblem(rows) : undefined
    if (problem) throw new FieldIssue('template_id', problem)
    const { rows: [last] } = await sql<{ number: number }>`select coalesce(max(number), 0) as number from forms.versions where template_id = ${values.template_id} and organization_id = ${tenant}`.execute(trx)
    return { ...values, number: last!.number + 1, questions: publishedAll(rows) }
  })

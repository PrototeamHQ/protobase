import { sql } from 'kysely'
import { f, FieldIssue, resource } from '@protobase/schema'
import { choicesIn } from '../../form/choices'
import { publicProblem } from '../../form/public-problem'
import type { Question, QuestionType } from '../../form/question'

type QuestionRow = { key: string; label: string; help: string | null; type: QuestionType; required: boolean; choices: string | null }

const published = ({ key, label, help, type, required, choices }: QuestionRow): Question => ({
  key, label, type, required, ...(help && { help }), ...(choices && { choices: choicesIn(choices) }),
})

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
  .prepare(async (values, { tenant, trx }) => {
    // Locked, so two people publishing at once get a number each
    const { rows: [template] } = await sql<{ access: string }>`select access from forms.templates where id = ${values.template_id} and organization_id = ${tenant} for update`.execute(trx)
    if (!template) throw new FieldIssue('template_id', 'There is no such form')
    const { rows } = await sql<QuestionRow>`select key, label, help, type, required, choices from forms.questions where template_id = ${values.template_id} and organization_id = ${tenant} order by position`.execute(trx)
    if (rows.length === 0) throw new FieldIssue('template_id', 'Add a question before you publish the form')
    const problem = template.access === 'public' ? publicProblem(rows) : undefined
    if (problem) throw new FieldIssue('template_id', problem)
    const { rows: [last] } = await sql<{ number: number }>`select coalesce(max(number), 0) as number from forms.versions where template_id = ${values.template_id} and organization_id = ${tenant}`.execute(trx)
    return { ...values, number: last!.number + 1, questions: rows.map(published) }
  })

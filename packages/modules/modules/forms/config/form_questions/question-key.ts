import { sql } from 'kysely'
import type { PrepareContext } from '@protobase/schema'
import { questionKey } from '../../form/names'

type QuestionRow = { template_id: string | number; label: string; type: string; choices?: string | null }

// Short and long text are kept alike, so a question may go from one to the other under its own key
const texts = ['text', 'long_text']
const typesKeptAs = (type: string) => (texts.includes(type) ? texts : [type])

/**
 * A new question gets its key from its label, and keeps it whatever it is called later. One whose answers are from now
 * on kept as another type gets another key, and so does one moved to another form, as every answer under one key is of
 * one type, whichever version asked it.
 */
export const keepQuestionKey = async <Row extends Partial<QuestionRow>>(values: Row, { operation, before, tenant, trx }: PrepareContext<any>): Promise<Row> => {
  const question: QuestionRow & { id?: string } = { ...before, ...values }
  if (operation === 'update' && typesKeptAs(question.type).includes(before.type) && String(question.template_id) === String(before.template_id)) return values
  const { rows } = await sql<{ key: string }>`
    select key from forms.questions where template_id = ${question.template_id} and organization_id = ${tenant} and id is distinct from ${question.id ?? null}
    union
    select asked.key from forms.versions, jsonb_to_recordset(questions) as asked (key text, type text)
    where template_id = ${question.template_id} and organization_id = ${tenant} and not (asked.type = any(${typesKeptAs(question.type)}))`.execute(trx)
  return { ...values, key: questionKey(question.label, rows.map(({ key }) => key)) }
}

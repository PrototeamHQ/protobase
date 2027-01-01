import { sql } from 'kysely'
import type { PrepareContext } from '@protobase/schema'
import { questionKey } from '../../form/names'

type QuestionRow = { template_id: string | number; label: string; type: string; choices?: string | null }

/**
 * A new question gets its key from its label. One whose type changes gets another when its answers so far are of the
 * old type, as every answer under one key is of one type, whichever version asked it.
 */
export const keepQuestionKey = async <Row extends Partial<QuestionRow>>(values: Row, { operation, before, trx }: PrepareContext<any>): Promise<Row> => {
  const question: QuestionRow & { id?: string } = { ...before, ...values }
  if (operation === 'update' && question.type === before.type) return values
  const { rows } = await sql<{ key: string }>`
    select key from forms.questions where template_id = ${question.template_id} and id is distinct from ${question.id ?? null}
    union
    select asked.key from forms.versions, jsonb_to_recordset(questions) as asked (key text, type text)
    where template_id = ${question.template_id} and asked.type <> ${question.type}`.execute(trx)
  return { ...values, key: questionKey(question.label, rows.map(({ key }) => key)) }
}

import { sql } from 'kysely'
import { FieldIssue, type PrepareContext } from '@protobase/schema'
import { checkAbout } from '../../form/about'
import { checkAnswers } from '../../form/check-answers'
import type { Question } from '../../form/question'
import { isAboutNow, type AboutResource } from '../about-records'
import { takeFiles } from '../../form/take-files'

type Submission = { template_id: string | number; version_id: string | number; title: string; answers: unknown; about: unknown }

/** Files a submission under the template of the version it fills in, its answers checked against the questions asked. */
export const checkSubmissionIn = (about: readonly AboutResource[]) => async <Row extends Partial<Submission>>(values: Row, { tenant, trx, takeFile, canRead, session }: PrepareContext<any>): Promise<Row> => {
  const { rows: [version] } = await sql<{ template_id: string; slug: string; name: string; questions: Question[]; archived: boolean; about: string | null }>`
    select v.template_id, t.slug, t.name, v.questions, t.archived, t.about from forms.versions v join forms.templates t on t.id = v.template_id
    where v.id = ${values.version_id} and v.organization_id = ${tenant}`.execute(trx)
  if (!version) throw new FieldIssue('version_id', 'There is no such form')
  if (version.archived || !isAboutNow(about, version.about)) throw new FieldIssue('version_id', 'This form is no longer filled in')
  const records = await checkAbout(values.about, version.about, { canRead, session })
  const answers = await takeFiles(version.slug, version.questions, checkAnswers(version.questions, values.answers), takeFile)
  return { ...values, template_id: version.template_id, title: version.name, answers, about: records }
}

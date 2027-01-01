import { sql } from 'kysely'
import { FieldIssue, type PrepareContext, type RecordAddress } from '@protobase/schema'
import { checkAbout, checkReadable } from '../../form/about'
import { checkAnswers } from '../../form/check-answers'
import type { Question } from '../../form/question'
import { isAboutNow, type AboutResource } from '../about-records'
import { answersAsSent, takeFiles } from '../../form/take-files'

type Submission = { template_id: string | number; version_id: string | number; title: string; answers: unknown; about: unknown; status: string; submitted_at: unknown; locked: boolean }

/**
 * Files a submission under the template of the version it fills in, its answers checked against the questions asked. A
 * draft may leave some open. One sent with a signature is locked.
 */
export const checkSubmissionIn = (about: readonly AboutResource[]) => async <Row extends Partial<Submission>>(values: Row, { before, tenant, trx, takeFile, canRead }: PrepareContext<any>): Promise<Row> => {
  if (before && values.answers === undefined && values.status === undefined) return values
  const { version_id, status } = { ...before, ...values } as Submission
  if (before?.status === 'submitted' && status === 'draft') throw new FieldIssue('status', 'A form that was sent is no draft again')
  const { rows: [version] } = await sql<{ template_id: string; slug: string; name: string; questions: Question[]; archived: boolean; about: string | null }>`
    select v.template_id, t.slug, t.name, v.questions, t.archived, t.about from forms.versions v join forms.templates t on t.id = v.template_id
    where v.id = ${version_id} and v.organization_id = ${tenant}`.execute(trx)
  if (!version) throw new FieldIssue('version_id', 'There is no such form')
  // One begun before it was archived is still finished, and one that was sent is still corrected once its resource has no forms
  if ((version.archived && !before) || (before?.status !== 'submitted' && !isAboutNow(about, version.about))) throw new FieldIssue('version_id', 'This form is no longer filled in')
  // One begun is gone on with only by who may still read what it is about
  if (before) await checkReadable(before.about as RecordAddress[], canRead)
  const records = before ? undefined : await checkAbout(values.about, version.about, canRead)
  const stored = (before?.answers ?? {}) as Record<string, unknown>
  const given = values.answers ?? answersAsSent(version.questions, stored)
  const answers = await takeFiles(version.slug, version.questions, checkAnswers(version.questions, given, { draft: status === 'draft' }), { stored, takeFile })
  const sent = {
    ...values,
    answers,
    ...(before?.status !== 'submitted' && { submitted_at: status === 'draft' ? null : new Date() }),
    locked: status !== 'draft' && version.questions.some(({ key, type }) => type === 'signature' && Object.hasOwn(answers, key)),
  }
  return before ? sent : { ...sent, template_id: version.template_id, title: version.name, about: records }
}

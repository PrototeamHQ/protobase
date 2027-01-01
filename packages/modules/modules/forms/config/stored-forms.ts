import { sql } from 'kysely'
import { formSource, type FormAsked, type FormTools, type RecordAddress } from '@protobase/schema'
import { formLayout } from '../form/form-layout'
import { askedOf, isFileType, type Question } from '../form/question'
import { questionModels } from '../form/question-fields'
import { isAboutNow, type AboutResource } from './about-records'

// Any other key no submission has, and Postgres would refuse it as a number
const isKey = (text: string) => /^\d{1,18}$/.test(text)

type StoredFiles = Record<string, string>
type StoredForm = { organization_id: string; name: string; thanks: string; access: 'signed_in' | 'public'; version_id: string; questions: Question[]; about: string | null; files: StoredFiles | null; documents: StoredFiles | null; records: RecordAddress[] | null }

// Where the PDFs of a version open, by the file each is stored as
const documentUrls = async (documents: StoredFiles, fileUrl: FormTools['fileUrl']) => {
  const urls = await Promise.all(Object.entries(documents).map(async ([uri, key]) => [uri, await fileUrl({ resource: 'form_documents', key, field: 'file', uri })] as const))
  return new Map(urls.flatMap(([uri, url]) => (url === undefined ? [] : [[uri, url] as const])))
}

/**
 * The published forms of `forms.templates`, each at its address: filling one in makes a submission of its version. One
 * about records of a resource that is no longer among `about` is not filled in.
 */
export const storedFormsIn = (about: readonly AboutResource[]) => formSource({
  about: Object.fromEntries(about.map(({ resource, key }) => [resource, key])),
  find: async (db, { name, version, submission, about: resource }, { fileUrl }) => {
    if (submission !== undefined && !isKey(submission)) return
    // One already begun opens in its own version, also once its form is archived
    const asked = submission === undefined
      ? sql`not t.archived ${version === undefined ? sql`` : sql`and v.id::text = ${version}`} ${resource === undefined ? sql`` : sql`and t.about = ${resource}`}`
      : sql`v.id = (select version_id from forms.submissions where id = ${submission}::bigint)`
    const { rows: [form] } = await sql<StoredForm>`
      select t.organization_id, t.name, t.thanks, t.access, t.about, v.id as version_id, v.questions,
        ${submission === undefined ? sql`null` : sql`(select jsonb_object_agg(question, id::text) from forms.answers where organization_id = t.organization_id and submission_id = ${submission}::bigint and file is not null)`} as files,
        (select jsonb_object_agg(file, id::text) from forms.documents where version_id = v.id) as documents,
        ${submission === undefined ? sql`null` : sql`(select about from forms.submissions where id = ${submission}::bigint)`} as records
      from forms.templates t join forms.versions v on v.template_id = t.id
      where t.slug = ${name} and ${asked}
      order by v.number desc limit 1`.execute(db)
    if (!form || !isAboutNow(about, form.about)) return
    const urls = await documentUrls(form.documents ?? {}, fileUrl)
    return {
      title: form.name,
      thanks: form.thanks,
      access: form.access,
      tenant: form.organization_id,
      version: String(form.version_id),
      questions: askedOf(form.questions).map(({ key }) => key),
      layout: formLayout(form.questions, urls),
      ...questionModels(name, form.questions),
      creates: { resource: 'form_submissions', values: { version_id: form.version_id }, answers: 'answers', status: { field: 'status', draft: 'draft', sent: 'submitted' }, ...(form.about !== null && { about: 'about' }) },
      ...(form.records && { about: form.records }),
      ...(form.questions.some(({ type }) => isFileType(type)) && { files: { resource: 'form_answers', field: 'file', keys: form.files ?? {} } }),
    }
  },
  list: async (db, { tenant, about: resource, key, user }) => {
    if (!isAboutNow(about, resource ?? null)) return []
    const { rows } = await sql<{ name: string; title: string }>`
      select slug as name, name as title from forms.templates t
      where organization_id = ${tenant} and not archived and ${resource === undefined ? sql`about is null` : sql`about = ${resource}`}
        and exists (select from forms.versions where template_id = t.id)
      order by t.name`.execute(db)
    // Those begun about any record when asked about none, so nobody has to remember what one was about
    const { rows: drafts } = await sql<{ name: string; title: string; key: string; saved_at: Date; about: RecordAddress[]; of: string | null }>`
      select t.slug as name, t.about as of, s.title, s.id::text as key, s.updated_at as saved_at, s.about
      from forms.submissions s join forms.templates t on t.id = s.template_id
      where s.organization_id = ${tenant} and s.submitted_by = ${user} and s.status = 'draft'
        ${resource === undefined ? sql`` : sql`and exists (select from forms.links where submission_id = s.id and resource = ${resource} and record_key = ${key})`}
      order by s.updated_at desc`.execute(db)
    return [
      ...drafts.filter(({ of }) => isAboutNow(about, of)).map(({ key, saved_at, about: records, of: _, ...draft }) => ({ ...draft, creates: 'form_submissions', draft: { key, savedAt: new Date(saved_at).toISOString(), about: records } })),
      ...rows.map((row) => ({ ...row, creates: 'form_submissions' })),
    ]
  },
  opens: async (db, asked) => {
    const keys = asked.flatMap(({ submission }) => (submission !== undefined && isKey(submission) ? [submission] : []))
    const { rows } = await sql<{ name: string; about: string | null; submission: string | null; versions: string[] }>`
      select t.slug as name, t.about, null as submission, array(select id::text from forms.versions where template_id = t.id) as versions from forms.templates t
      where not t.archived and t.slug in (${sql.join(asked.map(({ name }) => name))})
      union all select t.slug, t.about, s.id::text, array[s.version_id::text] from forms.submissions s join forms.templates t on t.id = s.template_id
      where s.id in (${keys.length > 0 ? sql.join(keys.map((key) => sql`${key}::bigint`)) : sql`null`})`.execute(db)
    const open = rows.filter((row) => row.versions.length > 0 && isAboutNow(about, row.about))
    // One already begun opens in its own version, whatever else is asked
    const fits = ({ version, about: resource, submission }: FormAsked, row: (typeof open)[number]) =>
      submission !== undefined || ((version === undefined || row.versions.includes(version)) && (resource === undefined || row.about === resource))
    return asked.filter((each) => open.some((row) => row.name === each.name && row.submission === (each.submission ?? null) && fits(each, row)))
  },
})

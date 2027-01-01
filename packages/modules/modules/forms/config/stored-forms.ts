import { sql } from 'kysely'
import { formSource } from '@protobase/schema'
import type { Question } from '../form/question'
import { isAboutNow, type AboutResource } from './about-records'
import { questionModels } from '../form/question-fields'

type StoredForm = { organization_id: string; name: string; thanks: string; access: 'signed_in' | 'public'; version_id: string; questions: Question[]; about: string | null }

/**
 * The published forms of `forms.templates`, each at its address: filling one in makes a submission of its version. One
 * about records of a resource that is no longer among `about` is not filled in.
 */
export const storedFormsIn = (about: readonly AboutResource[]) => formSource({
  about: Object.fromEntries(about.map(({ resource, key }) => [resource, key])),
  find: async (db, { name, version, about: resource }) => {
    const { rows: [form] } = await sql<StoredForm>`
      select t.organization_id, t.name, t.thanks, t.access, t.about, v.id as version_id, v.questions
      from forms.templates t join forms.versions v on v.template_id = t.id
      where t.slug = ${name} and not t.archived ${version === undefined ? sql`` : sql`and v.id::text = ${version}`} ${resource === undefined ? sql`` : sql`and t.about = ${resource}`}
      order by v.number desc limit 1`.execute(db)
    if (!form || !isAboutNow(about, form.about)) return
    return {
      title: form.name,
      thanks: form.thanks,
      access: form.access,
      tenant: form.organization_id,
      version: String(form.version_id),
      questions: form.questions.map(({ key }) => key),
      ...questionModels(name, form.questions),
      creates: { resource: 'form_submissions', values: { version_id: form.version_id }, answers: 'answers', ...(form.about !== null && { about: 'about' }) },
    }
  },
  list: async (db, { tenant, about: resource }) => {
    if (!isAboutNow(about, resource ?? null)) return []
    const { rows } = await sql<{ name: string; title: string }>`
      select slug as name, name as title from forms.templates t
      where organization_id = ${tenant} and not archived and ${resource === undefined ? sql`about is null` : sql`about = ${resource}`}
        and exists (select from forms.versions where template_id = t.id)
      order by t.name`.execute(db)
    return rows.map((row) => ({ ...row, creates: 'form_submissions' }))
  },
  opens: async (db, asked) => {
    const { rows } = await sql<{ name: string; about: string | null; versions: string[] }>`
      select t.slug as name, t.about, array(select id::text from forms.versions where template_id = t.id) as versions from forms.templates t
      where not t.archived and t.slug in (${sql.join(asked.map(({ name }) => name))})`.execute(db)
    const open = rows.filter((row) => row.versions.length > 0 && isAboutNow(about, row.about))
    return asked.filter(({ name, version, about: resource }) => open.some((row) => row.name === name && (version === undefined || row.versions.includes(version)) && (resource === undefined || row.about === resource)))
  },
})

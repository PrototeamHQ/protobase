import { sql } from 'kysely'
import { f, FieldIssue, resource } from '@protobase/schema'
import type { AboutResource } from '../about-records'
import { slugOf } from '../../form/names'
import { publicProblem } from '../../form/public-problem'
import type { Question } from '../../form/question'

// An app without such resources has no choice to give, so nothing may set it
const aboutField = (about: readonly AboutResource[]) => (about.length > 0 ? f.enum(about.map(({ resource }) => resource) as [string, ...string[]]) : f.enum(['none'] as [string, ...string[]]).readOnly())

/** forms.templates: a kind of form the business defines, such as a CO reading, which every submission of it is found by. Unique: (slug) */
export const formTemplatesIn = (about: readonly AboutResource[]) => resource('form_templates')
  .table('forms.templates')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    name: f.text().max(200).filterable().sortable(),
    slug: f.text().max(80).regex(/^([a-z0-9][a-z0-9_-]*)?$/, 'Use lowercase letters, digits, - and _').default('').filterable(),
    thanks: f.text().max(2000).default('Thank you. Your answers were sent.'),
    access: f.enum(['signed_in', 'public']).default('signed_in'),
    about: aboutField(about).optional().filterable(),
    archived: f.boolean().default(false).filterable(),
    versions: f.integer().rollup({ from: 'form_versions', via: 'template_id', fn: 'count' }),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .search((r) => [r.name])
  .tenant((r) => r.organization_id)
  .history()
  .prepare(async (values, { operation, before, tenant, trx, servesForm }) => {
    if (operation === 'update' && values.access === 'public') {
      const { rows: [live] } = await sql<{ questions: Question[] }>`select questions from forms.versions where template_id = ${before!.id} and organization_id = ${tenant} order by number desc limit 1`.execute(trx)
      const problem = publicProblem(live?.questions ?? [])
      if (problem) throw new FieldIssue('access', problem)
    }
    const { access, about: aboutResource } = { ...before, ...values }
    if (access === 'public' && aboutResource) throw new FieldIssue('about', 'Only people who sign in can fill in a form about a record')
    const slug = operation === 'create' ? values.slug || slugOf(values.name!) : values.slug
    if (slug === undefined) return values
    if (slug === '') throw new FieldIssue('slug', 'Give the form an address of letters and digits')
    if (servesForm(slug)) throw new FieldIssue('slug', `The app has a form of its own at the address "${slug}"`)
    const { rows: [taken] } = await sql`select from forms.templates where slug = ${slug} and id is distinct from ${before?.id ?? null}`.execute(trx)
    if (taken) throw new FieldIssue('slug', `Another form has the address "${slug}"`)
    return { ...values, slug }
  })

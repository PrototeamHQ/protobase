import { byRole, f, resource, where } from '@protobase/schema'
import type { AboutResource } from '../about-records'
import { checkSubmissionIn } from './check-submission'

type Written = { status: string; locked: boolean; submitted_by: string | null }

const isOwnDraft = (me: unknown, row: Written) => row.status === 'draft' && row.submitted_by === String(me)

/**
 * forms.submissions: a form somebody filled in. Every form of one kind is this resource filtered by its template. A draft
 * is only its maker's. Once sent, it is changed by the roles that update it, and neither changed nor deleted by anybody when it was signed.
 */
export const formSubmissionsIn = (about: readonly AboutResource[]) => resource('form_submissions')
  .table('forms.submissions')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').readOnly().filterable(),
    version_id: f.relation('form_versions').filterable().access({ update: () => false }),
    form: f.text().lookup({ via: 'template_id', field: 'slug' }),
    title: f.text().readOnly(),
    // Changed on their form alone, which asks for the version and every answer of it
    answers: f.json().access({ update: (ctx) => ctx.throughForm === true }),
    // Never read back, as it names records its reader may not read: that takes the right to read `form_links`
    about: f.json().default([]).access({ read: () => false, create: () => true, update: () => false }),
    has_about: f.boolean().readOnly().dbDefault(),
    has_files: f.boolean().readOnly().dbDefault(),
    status: f.enum(['draft', 'submitted']).default('submitted').filterable().access({ create: () => false, update: () => false }),
    locked: f.boolean().readOnly().dbDefault(),
    search_text: f.text().readOnly().dbDefault(),
    submitted_by: f.text().readOnly().optional().filterable(),
    submitted_at: f.timestamp().readOnly().optional().filterable().sortable(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .search((r) => [r.search_text])
  .tenant((r) => r.organization_id)
  .author((r) => r.submitted_by)
  // Who changed it and when, without the answers, as those of a draft are its maker's alone, also once it is sent
  .history({ ignore: ['answers', 'search_text'] })
  .access({
    // Whoever may fill in forms reads and changes their own drafts, whatever else their role lets them, so what is saved opens again
    read: byRole().and((ctx) => where.or(where.eq('status', 'submitted'), where.eq('submitted_by', String(ctx.user!.id))))
      .or(byRole('create').and((ctx) => (ctx.user?.id ? where.and(where.eq('status', 'draft'), where.eq('submitted_by', String(ctx.user.id))) : false))),
    update: byRole('create').and((ctx, row: Written) => isOwnDraft(ctx.user!.id, row))
      .or(byRole('update').and((_, row: Written) => row.status === 'submitted' && !row.locked)),
    delete: byRole('create').and((ctx, row: Written) => isOwnDraft(ctx.user!.id, row))
      .or(byRole('delete').and((_, row: Written) => row.status === 'submitted' && !row.locked)),
  })
  .prepare(checkSubmissionIn(about))

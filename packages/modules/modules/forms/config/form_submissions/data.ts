import { f, resource } from '@protobase/schema'
import type { AboutResource } from '../about-records'
import { checkSubmissionIn } from './check-submission'

/** forms.submissions: a form somebody filled in. Every form of one kind is this resource filtered by its template. It stays as it was sent. */
export const formSubmissionsIn = (about: readonly AboutResource[]) => resource('form_submissions')
  .table('forms.submissions')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').readOnly().filterable(),
    version_id: f.relation('form_versions').filterable(),
    title: f.text().readOnly(),
    answers: f.json(),
    // Never read back, as it names records its reader may not read: `form_links` holds them for who reads each
    about: f.json().default([]).access({ read: () => false, create: () => true }),
    has_about: f.boolean().readOnly().dbDefault(),
    has_files: f.boolean().readOnly().dbDefault(),
    search_text: f.text().readOnly().dbDefault(),
    submitted_by: f.text().readOnly().optional().filterable(),
    submitted_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .search((r) => [r.search_text])
  .tenant((r) => r.organization_id)
  .author((r) => r.submitted_by)
  .access({ update: () => false })
  .prepare(checkSubmissionIn(about))

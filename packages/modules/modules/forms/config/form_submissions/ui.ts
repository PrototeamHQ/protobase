import { l, view } from '@protobase/schema'
import type { formSubmissionsIn } from './data'

export const formSubmissionsView = view<ReturnType<typeof formSubmissionsIn>>('form_submissions')
  .title((r) => r.title)
  .names({ singular: 'Filled-in form', plural: 'Filled-in forms' })
  .icon('book-open')
  // One is made by filling in its form, which the list of forms opens
  .createOpens({ kind: 'list', resource: 'form_templates' })
  .import(false)
  // It is changed on the page of its form
  .editOpens({ kind: 'form', form: '{{form}}', submission: '{{id}}' })
  .fields((r) => ({
    template_id: r.template_id.label('Form'),
    version_id: r.version_id.label('Version'),
    status: r.status.label('Status').valueLabels({ draft: 'Draft', submitted: 'Sent' }).format('badge').valueColors({ draft: 'amber', submitted: 'green' }),
    search_text: r.search_text.label('Answers'),
    submitted_by: r.submitted_by.label('Filled in by user ID').help('Empty for a visitor without an account.'),
    submitted_at: r.submitted_at.label('Sent'),
    updated_at: r.updated_at.label('Saved'),
  }))
  .list((r) => ({ columns: [r.template_id, r.submitted_at, r.status, r.search_text, r.submitted_by], sort: [[r.submitted_at, 'desc']], search: [r.search_text] }))
  .filters((r, w) => [w.facets(r.template_id), w.facets(r.status), w.dateRange(r.submitted_at, { presets: ['7d', '30d', '90d', 'quarter', 'year'] })])
  .layout((r) => [
    l.section('Filled-in form', [r.template_id, r.status, r.submitted_at, r.submitted_by, r.version_id]),
    l.related('About', { resource: 'form_links', field: 'submission_id', columns: ['resource', 'record_key'], when: 'has_about = true' }),
    l.related('Answers', { resource: 'form_answers', field: 'submission_id', columns: ['label', 'answer'], sort: 'position', when: 'has_files = false' }),
    l.related('Answers', { resource: 'form_answers', field: 'submission_id', columns: ['label', 'answer', 'file'], sort: 'position', when: 'has_files = true' }),
    l.gallery('Photos', { photos: { resource: 'form_answers', field: 'submission_id', image: 'file', sort: 'position' } }),
  ])

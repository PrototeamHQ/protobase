import { view } from '@protobase/schema'
import type { formLinksIn } from './data'

export const formLinksView = view<ReturnType<typeof formLinksIn>>('form_links')
  .nav({ hidden: true })
  .title((r) => r.record_key)
  .names({ singular: 'Record a form is about', plural: 'Records forms are about' })
  .fields((r) => ({ submission_id: r.submission_id.label('Filled-in form'), template_id: r.template_id.label('Form'), resource: r.resource.label('Kind of record'), record_key: r.record_key.label('Record') }))
  .recordOpens({ kind: 'record', resource: '{{resource}}', key: '{{record_key}}' })
  .list((r) => ({ columns: [r.template_id, r.resource, r.record_key] }))

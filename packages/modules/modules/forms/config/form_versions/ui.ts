import { l, view } from '@protobase/schema'
import type { formVersions } from './data'

export const formVersionsView = view<typeof formVersions>('form_versions')
  .nav({ hidden: true })
  .title((r) => r.number)
  .names({ singular: 'Form version', plural: 'Form versions' })
  .fields((r) => ({
    template_id: r.template_id.label('Form'),
    number: r.number.label('Version'),
    published_by: r.published_by.label('Published by user ID'),
    published_at: r.published_at.label('Published'),
  }))
  .list((r) => ({ columns: [r.template_id, r.number, r.published_at, r.published_by] }))
  .layout((r) => [l.section('Version', [r.template_id, r.number, r.published_at, r.published_by, r.questions])])

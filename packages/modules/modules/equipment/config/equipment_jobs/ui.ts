import { l, view } from '@protobase/schema'
import type { equipmentJobs } from './data'
import { jobKindLabels } from './kinds'

export const equipmentJobsView = view<typeof equipmentJobs>('equipment_jobs')
  .names({ singular: 'Equipment job', plural: 'Equipment jobs' })
  .icon('book-open')
  .fields((r) => ({
    equipment_id: r.equipment_id.label('Equipment'),
    kind: r.kind.label('Type').format('badge')
      .valueLabels(jobKindLabels)
      .valueColors({ installed: 'blue', serviced: 'green', repaired: 'amber' }),
    done_on: r.done_on.label('Done on'),
    description: r.description.label('What was done').multiline(),
    reference: r.reference.help('What it belongs to, such as a work order or invoice number.').format('code'),
    recorded_by: r.recorded_by.label('Recorded by user ID'),
  }))
  .list((r) => ({ columns: [r.done_on, r.equipment_id, r.kind, r.description, r.reference], sort: [[r.done_on, 'desc']] }))
  .filters((r, w) => [w.facets(r.kind), w.dateRange(r.done_on, { presets: ['7d', '30d', '90d', 'quarter', 'year'] })])
  .layout((r) => [l.section('Job', [r.equipment_id, r.kind, r.done_on, r.description, r.reference, r.recorded_by])])

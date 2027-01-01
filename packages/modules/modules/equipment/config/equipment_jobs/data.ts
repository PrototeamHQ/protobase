import { f, resource } from '@protobase/schema'

/** service.equipment_jobs: what was done to a piece of equipment, and when. */
export const equipmentJobs = resource('equipment_jobs')
  .table('service.equipment_jobs')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    equipment_id: f.relation('equipment').filterable().sortable(),
    kind: f.enum(['installed', 'serviced', 'repaired']).filterable().sortable(),
    done_on: f.date().filterable().sortable(),
    description: f.text().optional(),
    reference: f.text().optional(),
    recorded_by: f.text().readOnly().optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .author((r) => r.recorded_by)
  .parent((r) => r.equipment_id, 'read')

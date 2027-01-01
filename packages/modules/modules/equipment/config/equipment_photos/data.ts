import { f, resource } from '@protobase/schema'

/** service.equipment_photos: photos of a piece of equipment beside the one of its serial number. */
export const equipmentPhotos = resource('equipment_photos')
  .table('service.equipment_photos')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    equipment_id: f.relation('equipment').filterable().sortable(),
    photo: f.file().capture(),
    caption: f.text().optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.equipment_id, 'read')

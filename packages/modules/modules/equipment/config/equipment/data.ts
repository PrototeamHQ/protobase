import { f, resource } from '@protobase/schema'

/** service.equipment. Unique: (organization_id, make, serial_number) */
export const equipment = resource('equipment')
  .table('service.equipment')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    // Make, model and serial number in one, which the database writes.
    name: f.text().readOnly(),
    company_id: f.relation('companies').filterable().sortable(),
    address: f.text().optional(),
    product_id: f.relation('products').optional().filterable().sortable(),
    make: f.text().filterable().sortable(),
    model: f.text().optional(),
    // Empty when nobody could read it.
    serial_number: f.text().optional().filterable().sortable(),
    serial_photo: f.file().capture().optional(),
    installed_on: f.date().optional().filterable().sortable(),
    warranty_until: f.date().optional().filterable().sortable(),
    created_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .search((r) => [r.name])

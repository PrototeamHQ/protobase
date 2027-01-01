import { f, resource } from '@protobase/schema'

/** hr.employees. Unique: (user_id, organization_id) */
export const employees = resource('employees')
  .table('hr.employees')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    name: f.text().sortable(),
    email: f.text().optional(),
    phone: f.text().optional(),
    job_title: f.text().optional(),
    department: f.text().optional().filterable().sortable(),
    manager_id: f.relation('employees').optional().filterable().sortable(),
    status: f.enum(['active', 'on_leave', 'left']).default('active').filterable().sortable(),
    hired_at: f.date().optional(),
    // The account this employee signs in with, by which a role can read the records that name the employee.
    user_id: f.text().optional().filterable(),
    created_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .search((r) => [r.name])

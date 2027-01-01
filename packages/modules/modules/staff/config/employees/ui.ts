import { l, view } from '@protobase/schema'
import type { employees } from './data'

export const employeesView = view<typeof employees>('employees')
  .title((r) => r.name)
  .names({ singular: 'Employee', plural: 'Employees' })
  .icon('users')
  .fields((r) => ({
    job_title: r.job_title.label('Job title'),
    manager_id: r.manager_id.label('Manager').choices({ filter: 'status != "left"', orderBy: 'name' }),
    status: r.status.format('badge')
      .valueLabels({ active: 'Active', on_leave: 'On leave', left: 'Left' })
      .valueColors({ active: 'green', on_leave: 'amber' }),
    hired_at: r.hired_at.label('Hired'),
    user_id: r.user_id.label('User ID').help('The account this employee signs in with, if any.'),
  }))
  .list((r) => ({ columns: [r.name, r.job_title, r.department, r.manager_id, r.status, r.email, r.phone], search: [r.name], sort: [[r.name, 'asc']] }))
  .filters((r, w) => [w.facets(r.status), w.facets(r.department)])
  .layout((r) => [
    l.section('Employee', [r.name, r.email, r.phone, r.user_id]),
    l.section('Job', [r.job_title, r.department, r.manager_id, r.status, r.hired_at]),
    l.related('Team', { resource: 'employees', field: 'manager_id', columns: ['name', 'job_title', 'department', 'status'] }),
  ])

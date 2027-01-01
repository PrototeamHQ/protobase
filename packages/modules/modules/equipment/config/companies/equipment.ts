import { extendResource, l } from '@protobase/schema'

/** What is installed at a company, on its own page. */
export const companyEquipment = extendResource('companies', {
  layout: () => [l.related('Equipment', { resource: 'equipment', field: 'company_id', columns: ['make', 'model', 'serial_number', 'address', 'warranty_until'] })],
})

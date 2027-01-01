import { extendResource, l } from '@protobase/schema'

/** Where a product was installed, on its own page. */
export const productEquipment = extendResource('products', {
  layout: () => [l.related('Installed', { resource: 'equipment', field: 'product_id', columns: ['serial_number', 'company_id', 'address', 'installed_on'] })],
})

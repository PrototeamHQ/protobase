import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** How many of each product lie where, kept from the moves in and out of each location. */
export const stock = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'stock',
    description: "How many of each product lie where: warehouses with their locations, every move in, out and between them, and the stock that leaves. Fits an app that keeps goods. Add it with products({ stock: true }).",
    export: 'stock',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'products', range: '*', reason: 'Stock counts products. Use products({ stock: true }) to add both' },
    ],
  },
  z.strictObject({}),
  () => ({}),
)

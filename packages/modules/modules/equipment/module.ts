import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The equipment installed at each company, by serial number, with its warranty, its photos and the jobs done on it. */
export const equipment = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'equipment',
    description: "The equipment installed at each customer, with its make, model, serial number, warranty, photos and every job done on it. Fits an app for a business that installs, services or repairs things.",
    export: 'equipment',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'contacts', range: '*', reason: 'Equipment is installed at a company' },
      { package: '@protobase/modules', module: 'products', range: '*', reason: 'Equipment can name the product it was sold as' },
    ],
  },
  z.strictObject({}),
)

import type { AppModule } from '@protobase/config'
import { products as catalog } from './modules/products/module'
import { stock } from './modules/stock/module'

/** What `products()` adds beside the catalog. */
export type ProductsOptions = {
  /** How many of each product lie where: warehouses, their locations and the moves between them. */
  stock?: boolean
}

type Products = {
  (options?: ProductsOptions & { stock?: false }): AppModule
  (options: ProductsOptions & { stock: true }): AppModule[]
  (options?: ProductsOptions): AppModule | AppModule[]
}

const notBoolean = { option: 'stock', message: 'Expected true or false.' }

/** The catalog, with a `stock` that is neither true nor false for doctor to report. */
const refused = (module: AppModule): AppModule => ({
  ...module,
  invalidOptions: [...module.invalidOptions ?? [], notBoolean],
  validateOptions: (unknownKeys) => [...module.validateOptions?.(unknownKeys) ?? [], notBoolean],
})

const select = ({ stock: stocked = false, ...options }: ProductsOptions = {}) => {
  if (typeof stocked !== 'boolean') return refused(catalog(options))
  return stocked ? [catalog(options), stock()] : catalog(options)
}

/** A catalog of products and, with `stock: true`, the stock of them. Each module also works by itself. */
export const products = Object.assign(select as Products, { manifest: catalog.manifest })

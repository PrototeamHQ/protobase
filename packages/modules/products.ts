import { products as catalog } from './modules/products/module'
import { stock } from './modules/stock/module'

/** What `products()` adds beside the catalog. */
export type ProductsOptions = {
  /** How many of each product lie where: warehouses, their locations and the moves between them. */
  stock?: boolean
}

/** A catalog of products and, with `stock: true`, the stock of them. Each module also works by itself. */
export const products = Object.assign(
  ({ stock: stocked = false, ...options }: ProductsOptions = {}) => (stocked ? [catalog(options), stock()] : catalog(options)),
  { manifest: catalog.manifest },
)

import { describe, expect, it } from 'vitest'
import { products, stock } from './index'

const ids = (...args: Parameters<typeof products>) => [products(...args)].flat().map(({ manifest }) => manifest.id)

describe('products', () => {
  it('is the catalog alone, and with stock the two modules', () => {
    expect(products()).toMatchObject({ manifest: { id: 'products' } })
    expect(ids({ stock: false })).toEqual(['products'])
    expect(ids({ stock: true })).toEqual(['products', 'stock'])
  })

  it('describes the catalog, as the command line adds it by that name', () => {
    expect(products.manifest.id).toBe('products')
    expect(stock().manifest.requirements).toMatchObject([{ module: 'products' }])
  })

  it('leaves an option it does not know for doctor to report', () => {
    const mistyped = { stock: false, stocks: true }
    expect(products(mistyped)).toMatchObject({ invalidOptions: expect.anything() })
  })
})

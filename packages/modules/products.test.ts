import type { AppModule } from '@protobase/config'
import { describe, expect, expectTypeOf, it } from 'vitest'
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
  it('is typed as one module without stock, and as a list with it', () => {
    expectTypeOf(products()).toEqualTypeOf<AppModule>()
    expectTypeOf(products({ stock: false })).toEqualTypeOf<AppModule>()
    expectTypeOf(products({ stock: true })).toEqualTypeOf<AppModule[]>()
    expectTypeOf(products({ stock: true as boolean })).toEqualTypeOf<AppModule | AppModule[]>()
  })

  it('adds stock for true only, and leaves any other value for doctor to report', () => {
    for (const stock of ['false', 'true', 0, 1, null]) {
      const mistyped = products({ stock } as object)
      const invalidOptions = [{ option: 'stock', message: 'Expected true or false.' }]
      expect(mistyped).toMatchObject({ manifest: { id: 'products' }, invalidOptions })
      expect(mistyped.validateOptions?.(() => ({ keys: [], unmatched: [] }))).toEqual(invalidOptions)
    }
  })
})

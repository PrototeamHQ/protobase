import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { defineModule } from './index'

const metadata = { id: 'notes', package: 'module-fixtures', export: 'notes', version: '1.0.0', protobase: '*' }

describe('defineModule', () => {
  it('uses the same schema for the caller type, defaults and discovery data', () => {
    const notes = defineModule(import.meta.url, metadata, z.strictObject({ label: z.string().default('Notes') }))
    expectTypeOf<Parameters<typeof notes>>().toEqualTypeOf<[options?: { label?: string | undefined }]>()
    expect(notes().options).toEqual({ label: 'Notes' })
    expect(notes.manifest.options).toMatchObject({ properties: { label: { type: 'string', default: 'Notes' } } })
    expect(notes({ label: 10 as unknown as string }).invalidOptions).toEqual([{ option: 'label', message: 'Expected a value of type string.' }])
    const plainObject = defineModule(import.meta.url, metadata, z.object({ label: z.string().optional() }))
    expect(plainObject({ typo: true } as {}).invalidOptions?.map(({ option }) => option)).toEqual(['typo'])
    const required = defineModule(import.meta.url, metadata, z.strictObject({ label: z.string() }))
    const withResources = defineModule(import.meta.url, metadata, z.strictObject({}), () => ({ resources: () => ({ builder: 42 }) }))
    expectTypeOf<Awaited<ReturnType<NonNullable<ReturnType<typeof withResources>['resources']>>>>().toEqualTypeOf<{ builder: number }>()
    expectTypeOf<Parameters<typeof required>>().toEqualTypeOf<[options: { label: string }]>()
  })
})

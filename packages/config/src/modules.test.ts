import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { checkModuleSettings, defineModule } from './index'

const metadata = { id: 'notes', package: 'module-fixtures', export: 'notes', version: '1.0.0', protobase: '*' }

describe('defineModule', () => {
  it('uses the same schema for the caller type, defaults and discovery data', () => {
    const notes = defineModule(import.meta.url, metadata, z.strictObject({ label: z.string().default('Notes') }))
    expectTypeOf<Parameters<typeof notes>>().toEqualTypeOf<[options?: { label?: string | undefined }]>()
    expect(notes().options).toEqual({ label: 'Notes' })
    expect(notes().configuredOptions).toEqual({})
    expect(notes({ label: 'Entry' }).configuredOptions).toEqual({ label: 'Entry' })
    expect(notes.manifest.options).toMatchObject({ properties: { label: { type: 'string', default: 'Notes' } } })
    expect(notes({ label: 10 as unknown as string }).invalidOptions).toEqual([{ option: 'label', message: 'Expected text.' }])
    const plainObject = defineModule(import.meta.url, metadata, z.object({ label: z.string().optional() }))
    expect(plainObject.manifest.options.additionalProperties).toBe(false)
    const required = defineModule(import.meta.url, metadata, z.strictObject({ label: z.string() }))
    const withResources = defineModule(import.meta.url, metadata, z.strictObject({}), () => ({ resources: () => ({ builder: 42 }) }))
    expectTypeOf<Awaited<ReturnType<NonNullable<ReturnType<typeof withResources>['resources']>>>>().toEqualTypeOf<{ builder: number }>()
    expectTypeOf<Parameters<typeof required>>().toEqualTypeOf<[options: { label: string }]>()
  })

  it('refuses intersections in module options when the constructor is defined', () => {
    const schema = z.object({ settings: z.intersection(z.object({ left: z.string() }), z.record(z.string(), z.string())) })
    expect(() => defineModule(import.meta.url, metadata, schema))
      .toThrow('Module module-fixtures/notes uses an intersection in its options schema')
  })

  it('requires an existing default for an option added to a released module', () => {
    const schema = z.object({ layout: z.enum(['list', 'grid']).default('grid') })
    const previous = defineModule(import.meta.url, metadata, z.object({}))
    const missing = defineModule(import.meta.url, metadata, schema, undefined, { layout: {} })
    const next = defineModule(import.meta.url, metadata, schema, undefined, { layout: { existingDefault: 'list' } })
    expect(() => checkModuleSettings(previous.manifest, missing.manifest)).toThrow('added kept option "layout" without an existingDefault')
    expect(() => checkModuleSettings(previous.manifest, next.manifest)).not.toThrow()
    expectTypeOf<Parameters<typeof next>>().toEqualTypeOf<[options?: { layout?: 'list' | 'grid' | undefined }]>()
  })

  it('checks both numeric defaults against their schema limits', () => {
    const schema = z.object({ count: z.number().int().min(1).max(5).default(2) })
    expect(() => defineModule(import.meta.url, metadata, schema, undefined, { count: { existingDefault: 6 } }))
      .toThrow('kept option "count" has an invalid existingDefault')
    const badDefault = z.object({ count: z.number().int().min(1).max(5).default(6) })
    expect(() => defineModule(import.meta.url, metadata, badDefault, undefined, { count: {} }))
      .toThrow('kept option "count" has a default outside its schema')
  })

  it('only publishes kept settings from the keep declarations', () => {
    const schema = z.object({ label: z.string().default('Notes') })
    const supplied = { ...metadata, keptOptions: { label: { default: 'External' } } }
    expectTypeOf<typeof supplied>().not.toExtend<Parameters<typeof defineModule>[1]>()
    const notes = defineModule(import.meta.url, supplied as typeof metadata, schema)
    expect(notes.manifest).not.toHaveProperty('keptOptions')
    expect(notes().options).toEqual({ label: 'Notes' })
  })

  it('rejects a kept default that changes when reapplied from the snapshot', () => {
    const count = z.number().transform((value) => value + 1).default(1)
    const schema = z.object({ count })
    expect(() => defineModule(import.meta.url, metadata, schema, undefined, { count: {} }))
      .toThrow('kept option "count" must preserve its default when parsed again')
  })

  it('refuses a kept default that includes a function', () => {
    const schema = z.object({ callback: z.function().default(() => () => 'notice') })
    expect(() => defineModule(import.meta.url, metadata, schema, undefined, { callback: {} }))
      .toThrow('kept option "callback" needs a public JSON default')
  })
})

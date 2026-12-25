import { defineModule, type AppModule } from '@protobase/config'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { ModuleOptionsError, selectModules } from './selection'

const metadata = { id: 'notes', package: 'module-fixtures', export: 'notes', version: '1.0.0', protobase: '*' }
const config = (module: AppModule) => [{ config: { modules: [module] }, label: 'app' }]

it('refuses unknown keys inside tuples, nullable objects, unions and records', () => {
  const shape = z.object({ label: z.string().optional() })
  const union = z.union([z.object({ style: z.literal('classic'), label: z.string().optional() }), z.object({ style: z.literal('compact'), size: z.number().optional() })])
  const schema = z.object({
    tuple: z.tuple([shape]),
    nullable: shape.nullable(),
    unions: z.array(union),
    record: z.record(z.string(), shape),
  })
  const make = defineModule(import.meta.url, metadata, schema)
  const base = { tuple: [{}] as [{}], nullable: null, unions: [{ style: 'classic' as const }], record: {} }
  expect(selectModules(config(make(base)))).toHaveLength(1)
  const wrong = JSON.parse('{"tuple":[{"lable":"a"}],"nullable":{"lable":"b"},"unions":[{"style":"classic","label":"ok","lable":"c"},{"style":"compact","size":1,"szie":2}],"record":{"first":{"lable":"d"}}}')
  try {
    selectModules(config(make(wrong)))
    throw new Error('Expected unknown options to fail')
  } catch (error) {
    expect(error).toBeInstanceOf(ModuleOptionsError)
    const paths = (error as ModuleOptionsError).issues.map(({ option }) => option)
    expect(paths.sort()).toEqual(['nullable.lable', 'record.first.lable', 'tuple.0.lable', 'unions.0.lable', 'unions.1.szie'])
  }
})

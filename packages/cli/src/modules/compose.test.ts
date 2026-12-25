import type { AppModule } from '@protobase/config'
import { defineRoles, f, resource } from '@protobase/schema'
import { expect, it } from 'vitest'
import type { ProjectFiles } from '../config/project-files'
import { composeModules } from './compose'

const module = (id: string, config?: AppModule['config']): AppModule => ({
  entry: `file:///fixtures/${id}/module.ts`,
  manifest: { package: 'fixtures', id, export: id, version: '1.0.0', protobase: '*', options: {} },
  options: {}, config,
})

const files = (options: Partial<ProjectFiles> = {}): ProjectFiles => ({
  functions: {}, module: () => undefined, folder: () => [], package: async () => ({}), ...options,
})
const rows = (name: string, table: string) => resource(name).table(table).fields({ id: f.integer() }).primaryKey((r) => r.id)
const sources = (name: string, table: string) => files({ resources: async () => ({ rows: rows(name, table) }) })
const roles = () => files({ module: () => async () => ({ default: defineRoles({ writer: [] }) }) })

it.each([
  { kind: 'resource "rows"', one: sources('rows', 'first'), two: sources('rows', 'second') },
  { kind: 'table "public.rows"', one: sources('first', 'rows'), two: sources('second', 'public.rows') },
  { kind: 'function "store"', one: files({ functions: { store: async () => ({}) } }), two: files({ functions: { store: async () => ({}) } }) },
  { kind: 'role "writer"', one: roles(), two: roles() },
])('names both modules defining the same $kind', async ({ kind, one, two }) => {
  const config = { modules: [module('first'), module('second')] }
  await expect(composeModules([{ config, files: files(), label: 'app' }], (module) => module.manifest.id === 'first' ? one : two, '1.0.0', () => undefined))
    .rejects.toThrow(`${kind} is defined twice, by module "fixtures/first" and by module "fixtures/second"`)
})

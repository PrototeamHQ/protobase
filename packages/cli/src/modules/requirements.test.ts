import type { AppModule, ModuleRequirement } from '@protobase/config'
import { expect, it } from 'vitest'
import { ModuleRequirementsError, orderModules } from './requirements'
import { selectModules } from './selection'

const make = (id: string, version: string, requirements: ModuleRequirement[] = [], options: object = {}, pkg = 'fixtures') =>
  ({ entry: `file:///example/${id}/module.ts`, manifest: { package: pkg, id, export: id, version, protobase: '^1', requirements, options: {} }, options }) satisfies AppModule

const needs = (module: string, pkg = 'fixtures'): ModuleRequirement => ({ module, package: pkg, range: '^2', reason: `Uses ${module}` })

it('reports all missing and incompatible requirements and their remedies', () => {
  const given = [make('linked', '1.0.0', [needs('missing'), needs('old'), needs('external', 'other')]), make('old', '1.0.0'), make('external', '1.0.0', [], {}, 'other')]
  try {
    orderModules(given, '1.0.0', new Map(), () => undefined)
    throw new Error('Expected requirements to fail')
  } catch (error) {
    expect(error).toBeInstanceOf(ModuleRequirementsError)
    expect((error as ModuleRequirementsError).issues.map(({ dependency, found }) => [dependency, found])).toEqual([
      ['fixtures/missing', undefined], ['fixtures/old', '1.0.0 (local copy)'], ['other/external', '1.0.0 (local copy)'],
    ])
    expect((error as Error).message).toContain('Copy the source of fixtures/linked')
  }
})

it('allows mutual requirements from one installed release but checks a local copy', () => {
  const left = make('left', '1.0.0', [needs('right')])
  const right = make('right', '1.0.0', [needs('left')])
  expect(orderModules([left, right], '1.0.0', new Map(), () => 'same package')).toEqual([right, left])
  expect(() => orderModules([left, right], '1.0.0', new Map(), (module) => module === left ? 'same package' : undefined)).toThrow('1.0.0 (local copy)')
})

it('uses an explicit binding to an app resource and rejects a missing target even with the dependency enabled', () => {
  const need = { ...needs('table'), resourceOption: 'source' }
  const addon = make('addon', '1.0.0', [need], { source: 'existing' })
  const dependency = make('table', '2.0.0')
  expect(orderModules([addon], '1.0.0', new Map([['existing', '']]), () => undefined)).toEqual([addon])
  expect(() => orderModules([addon, dependency], '1.0.0', new Map(), () => 'same')).toThrow('must name a resource')
})

it('collects group members and reports both settings when they differ', () => {
  const notes = make('notes', '1.0.0', [], { title: 'Notes' })
  const label = 'protobase.config.ts'
  expect(selectModules([{ label, config: { modules: [[notes], notes] } }])).toEqual([
    { module: notes, places: [`${label} modules[0][0]`, `${label} modules[1]`] },
  ])
  expect(() => selectModules([{ label, config: { modules: [[notes], { ...notes, options: { title: 'Saved' } }] } }]))
    .toThrow('different options in protobase.config.ts modules[0][0] and protobase.config.ts modules[1]')
})

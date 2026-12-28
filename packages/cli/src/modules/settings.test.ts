import { defineModule, type ModuleSettings } from '@protobase/config'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { selectModules } from './selection'
import { requireRecordedSettings } from './settings'

const key = 'fixture-modules/notes'
const metadata = { id: 'notes', package: 'fixture-modules', export: 'notes', version: '2.0.0', protobase: '*' }
const schema = z.object({
  layout: z.enum(['list', 'grid']).default('grid'),
  display: z.object({ count: z.number().int().min(1).max(5) }).default({ count: 4 }),
  secret: z.string().optional(),
  callback: z.function().optional(),
})
const notes = (entry = import.meta.url) => defineModule(entry, metadata, schema,
  ({ layout, display }) => ({ resources: () => ({ layout, count: display.count }) }),
  { layout: { existingDefault: 'list' }, display: { existingDefault: { count: 1 } } })

it('records public defaults for new installs and resolves grouped module contributions', async () => {
  const callback = () => 'notice'
  const group = [notes()({ layout: 'list', secret: 'private value', callback })]
  const [selected] = selectModules([{ config: { modules: [group] }, label: 'app' }])
  expect(selected?.settings).toEqual({ layout: 'grid', display: { count: 4 } })
  expect(selected?.added).toEqual([['layout', 'grid'], ['display', { count: 4 }]])
  expect(selected?.module.options).toMatchObject({ layout: 'list', secret: 'private value' })
  expect(typeof (selected?.module.options as { callback: unknown }).callback).toBe('function')
  expect(await selected?.module.resources?.()).toEqual({ layout: 'list', count: 4 })
})

it('uses saved defaults, adds the existing default, and lets the app override one option', async () => {
  const selection = [{ config: { modules: [notes()({ layout: 'grid' })] }, label: 'app' }]
  const result = selectModules(selection, { installed: { [key]: { layout: 'list' } } })
  expect(result[0]?.settings).toEqual({ layout: 'list', display: { count: 1 } })
  expect(result[0]?.added).toEqual([['display', { count: 1 }]])
  expect(() => requireRecordedSettings(result)).toThrow('Module settings have not been recorded: fixture-modules/notes.display')
  expect(await result[0]?.module.resources?.()).toEqual({ layout: 'grid', count: 1 })
})

it('checks previously saved names and numeric limits even when the config supplies a valid override', () => {
  const sources = [{ config: { modules: [notes()({ layout: 'grid', display: { count: 3 } })] }, label: 'app' }]
  expect(() => selectModules(sources, { installed: { [key]: { layout: 'legacy' } } }))
    .toThrow('has recorded layout = "legacy", which this version cannot use. Choose "list" or "grid". To keep the old behavior, eject the module before upgrading.')
  expect(() => selectModules(sources, { installed: { [key]: { display: { count: 8 } } } }))
    .toThrow('has recorded display = {"count":8}, which this version cannot use. Too big')
})

it('refuses a new kept option without an existing default for an installed module', () => {
  const make = defineModule(import.meta.url, metadata, schema, undefined, { layout: {} })
  const sources = [{ config: { modules: [make()] }, label: 'app' }]
  expect(() => selectModules(sources, { installed: { [key]: {} } }))
    .toThrow('added kept option "layout" without an existingDefault')
})

it('uses the same record after disabling and copying a module', async () => {
  const settings: ModuleSettings = { layout: 'list', display: { count: 2 } }
  const installed = { [key]: settings }
  expect(selectModules([], { installed })).toEqual([])
  const copy = notes('file:///app/modules/notes/module.ts')()
  const [selected] = selectModules([{ config: { modules: [copy] }, label: 'app' }], { installed })
  expect(selected?.settings).toEqual(settings)
  expect(selected?.added).toEqual([])
  expect(await selected?.module.resources?.()).toEqual({ layout: 'list', count: 2 })
})

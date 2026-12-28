import { defineModule, type ModuleSettings } from '@protobase/config'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { selectModules } from './selection'
import { requireRecordedSettings, settingsSummary } from './settings'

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
  expect(selected?.changes).toEqual([
    { kind: 'added', option: 'layout', value: 'grid' },
    { kind: 'added', option: 'display', value: { count: 4 } },
  ])
  expect(selected?.module.options).toMatchObject({ layout: 'list', secret: 'private value' })
  expect(typeof (selected?.module.options as { callback: unknown }).callback).toBe('function')
  expect(await selected?.module.resources?.()).toEqual({ layout: 'list', count: 4 })
})

it('uses saved defaults, adds the existing default, and lets the app override one option', async () => {
  const selection = [{ config: { modules: [notes()({ layout: 'grid' })] }, label: 'app' }]
  const result = selectModules(selection, { installed: { [key]: { layout: 'list' } } })
  expect(result[0]?.settings).toEqual({ layout: 'list', display: { count: 1 } })
  expect(result[0]?.changes).toEqual([{ kind: 'added', option: 'display', value: { count: 1 } }])
  expect(() => requireRecordedSettings(result)).toThrow('Module settings need a migration: fixture-modules/notes.display')
  expect(await result[0]?.module.resources?.()).toEqual({ layout: 'grid', count: 1 })
})

it('reports unsupported saved names and numeric values when the app has not chosen valid replacements', () => {
  const sources = [{ config: { modules: [notes()()] }, label: 'app' }]
  expect(() => selectModules(sources, { installed: { [key]: { layout: 'legacy' } } }))
    .toThrow('has recorded layout = "legacy", which this version cannot use. Choose "list" or "grid". Set "layout" in the module\'s constructor options in protobase.config.ts, then run protobase migration. To keep the old behavior, eject the module before upgrading.')
  expect(() => selectModules(sources, { installed: { [key]: { display: { count: 8 } } } }))
    .toThrow('has recorded display = {"count":8}, which this version cannot use. Too big')
})

it('can list a retired option as an issue while still applying valid saved options', () => {
  const sources = [{ config: { modules: [notes()()] }, label: 'app' }]
  const [selected] = selectModules(sources, { checkOptions: false, installed: { [key]: { layout: 'legacy', display: { count: 2 } } } })
  expect(selected?.module.invalidOptions).toEqual([
    { option: 'layout', message: expect.stringContaining('has recorded layout = "legacy"') },
  ])
  expect(selected?.module.options).toEqual({ layout: 'grid', display: { count: 2 } })
})

it.each(['explicit', 'implicit'])('lists a retired option once when the %s selection comes first', (first) => {
  const make = notes()
  const explicit = make({ layout: 'grid' })
  const implicit = make()
  const modules = first === 'explicit' ? [explicit, [implicit, implicit]] : [[implicit, implicit], explicit]
  const sources = [{ config: { modules }, label: 'app' }]
  const installed = { [key]: { layout: 'legacy', display: { count: 2 } } }
  const selected = selectModules(sources, { installed, checkOptions: false })
  expect(selected).toHaveLength(1)
  expect(selected[0]?.module.invalidOptions).toEqual([
    { option: 'layout', message: expect.stringContaining('has recorded layout = "legacy"') },
  ])
  expect(() => selectModules(sources, { installed })).toThrow('has recorded layout = "legacy"')
})

it('plans an explicit replacement for a retired value and omits the switch hint for configured options', () => {
  const sources = [{ config: { modules: [notes()({ layout: 'list', display: { count: 4 } })] }, label: 'app' }]
  const selection = selectModules(sources, { installed: { [key]: { layout: 'legacy', display: { count: 2 } } } })
  expect(selection[0]?.settings).toEqual({ layout: 'list', display: { count: 2 } })
  expect(selection[0]?.changes).toEqual([{ kind: 'replaced', option: 'layout', value: 'list' }])
  expect(() => requireRecordedSettings(selection)).toThrow('Module settings need a migration: fixture-modules/notes.layout')
  expect(settingsSummary(selection)).toEqual(['Replaced retired fixture-modules/notes option "layout" with "list" from the app config.'])
})

it('plans to remove a setting that the module deleted', () => {
  const sources = [{ config: { modules: [notes()()] }, label: 'app' }]
  const selection = selectModules(sources, { installed: { [key]: { layout: 'list', display: { count: 2 }, obsolete: true } } })
  expect(selection[0]?.settings).toEqual({ layout: 'list', display: { count: 2 } })
  expect(selection[0]?.changes).toEqual([{ kind: 'removed', option: 'obsolete', value: true }])
  expect(() => requireRecordedSettings(selection)).toThrow('Module settings need a migration: fixture-modules/notes.obsolete')
  expect(settingsSummary(selection)).toContain('Removed recorded option "obsolete" from fixture-modules/notes.')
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
  expect(selected?.changes).toEqual([])
  expect(await selected?.module.resources?.()).toEqual({ layout: 'list', count: 2 })
})

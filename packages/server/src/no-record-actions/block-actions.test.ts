import { describe, expect, it } from 'vitest'
import { Action, Card } from '@protobase/layout'
import { f, l, resource, view, type AppAddress, type BlockElementModel } from '@protobase/schema'
import { checkBlockActions } from './block-actions'

const apps = resource('apps').table('apps').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id)
const tree = Card({ children: Action({ name: 'cancel_plan' }) }) as unknown as BlockElementModel
const input = { models: { apps: apps.toModel() }, actions: () => new Set<string>(), pages: new Set<string>(), functions: new Set(['cancel-plan']), dialogs: [] }

describe('checkBlockActions', () => {
  it("takes a block tree's own flows that call the app's functions, their slots reading the record", () => {
    const written = view<typeof apps>('apps').layout(() => [l.blocks(tree, { actions: (a) => [a.flow('cancel_plan', { label: 'Cancel plan', steps: [{ call: 'cancel-plan', body: { app: '{{id}}' } }] })] })]).toModel()
    expect(() => checkBlockActions([written], input)).not.toThrow()
  })

  it("reads the record page's own record as @root, its fields checked, as the docs write it", () => {
    const written = (body: Record<string, string>) => view<typeof apps>('apps').layout(() => [l.blocks(tree, { actions: (a) => [a.flow('cancel_plan', { label: 'Cancel plan', steps: [{ call: 'cancel-plan', body }] })] })]).toModel()
    expect(() => checkBlockActions([written({ app: '{{@root.id}}', name: '{{name}}' })], input)).not.toThrow()
    expect(() => checkBlockActions([written({ app: '{{@root.nope}}' })], input)).toThrow('"{{@root.nope}}": "nope" is no field of apps')
  })

  it("checks the record page's fields a link's web address fills", () => {
    const linked = (href: string) => view<typeof apps>('apps').layout(() => [l.blocks(Card({ children: Action({ name: 'open' }) }) as unknown as BlockElementModel, { actions: (a) => [a.link('open', { label: 'Open', href })] })]).toModel()
    expect(() => checkBlockActions([linked('https://example.test/{{@root.name}}')], input)).not.toThrow()
    expect(() => checkBlockActions([linked('https://example.test/{{@root.nope}}')], input)).toThrow('its link fills {{@root.nope}}, which is no field of apps')
  })

  it("checks those an address in the app fills, in its key, filter and values alike", () => {
    const linked = (to: AppAddress) => view<typeof apps>('apps').layout(() => [l.blocks(Card({ children: Action({ name: 'open' }) }) as unknown as BlockElementModel, { actions: (a) => [a.link('open', { label: 'Open', to })] })]).toModel()
    expect(() => checkBlockActions([linked({ kind: 'record', resource: 'apps', key: '{{@root.id}}' })], input)).not.toThrow()
    for (const to of [{ kind: 'record', resource: 'apps', key: '{{@root.nope}}' }, { kind: 'create', resource: 'apps', values: { name: '{{@root.nope}}' } }] as AppAddress[]) {
      expect(() => checkBlockActions([linked(to)], input)).toThrow('its link fills {{@root.nope}}, which is no field of apps')
    }
  })

  it('refuses a condition that compares the reader with a bare name, which is read as text', () => {
    const held = (when: string) => view<typeof apps>('apps').layout(() => [l.blocks(tree, { actions: (a) => [a.flow('cancel_plan', { label: 'Cancel plan', when, steps: [{ call: 'cancel-plan' }] })] })]).toModel()
    expect(() => checkBlockActions([held('@user.id = owner')], input)).toThrow('write the field first, as owner = @user.id')
    for (const when of ['owner = @user.id', "@user.roles:'admin'", "state = 'open'"]) expect(() => checkBlockActions([held(when)], input)).not.toThrow()
  })

  it('refuses one that calls a function the app does not have, or asks first', () => {
    const written = view<typeof apps>('apps')
      .layout(() => [l.blocks(tree, { actions: (a) => [a.flow('cancel_plan', { label: 'Cancel plan', confirm: 'Sure?', steps: [{ call: 'stop-plan' }] })] })])
      .toModel()
    expect(() => checkBlockActions([written], input)).toThrow(/View "apps" blocks: action "cancel_plan": a block action asks nothing first[\s\S]*stop-plan/)
  })
})

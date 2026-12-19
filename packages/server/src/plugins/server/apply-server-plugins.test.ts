import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { Dialog, Page, Text, dialog, page, shell } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { applyServerPlugins, type PluggableConfig } from './apply-server-plugins'
import { defineServerPlugin, type ServerPluginContribution } from './server-plugin'

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly(), title: f.text(), size: f.integer() })
  .primaryKey((r) => r.id)
const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly() }).primaryKey((r) => r.id)

const tasksView = view<typeof tasks>('tasks')
  .fields((r) => ({ size: r.size.label('Size') }))
  .actions((a) => [a.update('finish', { label: 'Finish', set: { title: 'done' } })])

const config = (): PluggableConfig => ({
  resources: [tasks.toModel(), notes.toModel()],
  views: [tasksView],
  pages: [page('home', Page({ title: 'Home', children: Text({ children: 'Hi' }) }))],
  dialogs: [],
  functions: { ping: () => new Response('pong') },
  frames: ['Spend'],
  sessionFacts: { member: () => true },
})

const adding = (contribution: ServerPluginContribution, name = 'review-tools') => ({ plugin: defineServerPlugin({ name, contribute: () => contribution }), source: '@acme/review-tools' })

const viewOf = (views: PluggableConfig['views'], resource: string) => views.map((entry) => entry.toModel()).find((model) => model.resource === resource)!

describe('applyServerPlugins', () => {
  it('leaves the config as it is without plugins', () => {
    const given = config()
    const plugged = applyServerPlugins(given, [], {})
    expect(plugged.views).toBe(given.views)
    expect(plugged).toMatchObject({ readers: {}, frames: {}, shells: [] })
  })

  it("calls each plugin with its parsed settings, the app's own config and the environment", () => {
    const seen: unknown[] = []
    const plugin = defineServerPlugin({
      name: 'review-tools',
      settings: z.object({ tone: z.enum(['blue', 'green']).default('blue') }),
      contribute: ({ settings, config: own, env }) => {
        seen.push(settings, own.resources.map((model) => model.name), own.views.map((model) => model.resource), env.REGION)
        return {}
      },
    })
    applyServerPlugins(config(), [{ plugin, source: 'x' }], { REGION: 'eu' })
    applyServerPlugins(config(), [{ plugin, settings: { tone: 'green' }, source: 'x' }], {})
    expect(seen).toEqual([{ tone: 'blue' }, ['tasks', 'notes'], ['tasks'], 'eu', { tone: 'green' }, ['tasks', 'notes'], ['tasks'], undefined])
  })

  it('stops startup on settings the plugin refuses, and on settings for one that takes none', () => {
    const plugin = defineServerPlugin({ name: 'review-tools', settings: z.object({ tone: z.enum(['blue']) }), contribute: () => ({}) })
    expect(() => applyServerPlugins(config(), [{ plugin, settings: { tone: 'red' }, source: '@acme/review-tools' }], {})).toThrow(/The server plugin "review-tools" \(@acme\/review-tools\) is given settings it refuses:\n {2}- tone: /)
    expect(() => applyServerPlugins(config(), [{ ...adding({}), settings: { tone: 'red' } }], {})).toThrow('The server plugin "review-tools" (@acme/review-tools) takes no settings, but is given tone')
  })

  it('adds views, pages, dialogs, functions and frame pages after the app\'s own', () => {
    const notesView = view<typeof notes>('notes')
    const review = page('review', Page({ title: 'Review', children: Text({ children: 'Queue' }) }))
    const confirm = dialog('confirm_review', Dialog({ title: 'Review', children: Text({ children: 'Sure?' }) }))
    const plugged = applyServerPlugins(config(), [adding({ views: [notesView], pages: [review], dialogs: [confirm], functions: { 'review-sync': () => new Response('ok') }, frames: { ReviewMap: { src: '/frames/review-map.abc.html', sha256: 'abc' } } })], {})
    expect(plugged.views.map((entry) => entry.toModel().resource)).toEqual(['tasks', 'notes'])
    expect(plugged.pages.map((entry) => entry.toModel().name)).toEqual(['home', 'review'])
    expect(plugged.dialogs.map((entry) => entry.toModel().name)).toEqual(['confirm_review'])
    expect(Object.keys(plugged.functions)).toEqual(['ping', 'review-sync'])
    expect(plugged.frames).toEqual({ ReviewMap: { src: '/frames/review-map.abc.html', sha256: 'abc' } })
  })

  it('stops startup on a name the app or another plugin already has', () => {
    const home = page('home', Page({ title: 'Mine', children: Text({ children: 'x' }) }))
    expect(() => applyServerPlugins(config(), [adding({ pages: [home] })], {})).toThrow('The server plugin "review-tools" (@acme/review-tools) adds the page "home", which the app already has; rename one of them')
    expect(() => applyServerPlugins(config(), [adding({ functions: { ping: () => new Response('') } })], {})).toThrow('adds the function "ping", which the app already has')
    const frame = { frames: { Map: { src: '/frames/map.html' } } }
    expect(() => applyServerPlugins(config(), [adding(frame), adding(frame, 'other-tools')], {})).toThrow('The server plugin "other-tools" (@acme/review-tools) adds the frame "Map", which The server plugin "review-tools" (@acme/review-tools) already has')
    expect(() => applyServerPlugins(config(), [adding({ frames: { Spend: { src: '/frames/spend.html' } } })], {})).toThrow('adds the frame "Spend", which the app already has')
    expect(() => applyServerPlugins(config(), [adding({}), adding({})], {})).toThrow('@acme/review-tools adds the server plugin "review-tools", which @acme/review-tools already has')
  })

  it("adds actions to every view of a resource after its own, and field hints under the view's own", () => {
    const plugged = applyServerPlugins(config(), [adding({ actions: { tasks: (a) => [a.link('open-board', { label: 'Board', href: 'https://board.example.com/{{id}}' })] }, fields: { tasks: { size: { label: 'Points', suffix: ' pt' }, title: { help: 'Short' } } } })], {})
    const tasksModel = viewOf(plugged.views, 'tasks')
    expect(tasksModel.actions.map((action) => action.name)).toEqual(['finish', 'open-board'])
    expect(tasksModel.fields.size).toEqual({ label: 'Size', suffix: ' pt' })
    expect(tasksModel.fields.title).toEqual({ help: 'Short' })
  })

  it('stops startup on an action the view has, and on additions to what the app does not have', () => {
    const finish = adding({ actions: { tasks: (a) => [a.update('finish', { label: 'Again', set: { title: 'x' } })] } })
    expect(() => viewOf(applyServerPlugins(config(), [finish], {}).views, 'tasks')).toThrow('The server plugins add the action "finish" to a view of "tasks", which already has one of that name')
    expect(() => applyServerPlugins(config(), [adding({ actions: { invoices: () => [] } })], {})).toThrow('adds actions to the resource "invoices", which the app does not have')
    expect(() => applyServerPlugins(config(), [adding({ actions: { notes: () => [] } })], {})).toThrow('adds actions to the views of "notes", which has none')
    expect(() => applyServerPlugins(config(), [adding({ fields: { tasks: { colour: { label: 'Colour' } } } })], {})).toThrow('gives hints for the field "colour" of "tasks", which has no such field')
  })

  it('adds reader fields to resources, reading fields they have, and lets views give them hints', () => {
    const compute = () => []
    const plugged = applyServerPlugins(config(), [adding({ readerFields: { tasks: { is_big: { field: f.boolean(), reads: ['size'], compute } } }, fields: { tasks: { is_big: { label: 'Big' } } } })], {})
    expect(plugged.readers.tasks!.is_big!.model).toMatchObject({ name: 'is_big', type: 'boolean', readOnly: true, nullable: true, reader: { reads: ['size'] } })
    expect(plugged.readers.tasks!.is_big!.definition).toEqual({ reads: ['size'], compute })
    expect(viewOf(plugged.views, 'tasks').fields.is_big).toEqual({ label: 'Big' })
    expect(() => applyServerPlugins(config(), [adding({ readerFields: { tasks: { is_big: { field: f.boolean(), reads: ['weight'], compute } } } })], {})).toThrow('adds the reader field "is_big" to "tasks", which reads "weight", no field of it')
  })

  it('joins the session facts and takes each shell with its label', () => {
    const guest = () => false
    const plugged = applyServerPlugins(config(), [adding({ sessionFacts: { guest }, shell: shell({ actions: (a) => [a.link('help', { label: 'Help', href: 'https://help.example.com' })] }) })], {})
    expect(Object.keys(plugged.sessionFacts)).toEqual(['member', 'guest'])
    expect(plugged.shells).toEqual([{ shell: expect.objectContaining({ actions: [expect.objectContaining({ name: 'help' })] }), label: 'The server plugin "review-tools" (@acme/review-tools)' }])
  })

  it('stops on a session fact the app has, and on a name a condition cannot read', () => {
    expect(() => applyServerPlugins(config(), [adding({ sessionFacts: { member: () => true } })], {})).toThrow('adds the session fact "member", which the app already has')
    expect(() => applyServerPlugins(config(), [adding({ sessionFacts: { isGuest: () => true } })], {})).toThrow('names the session facts "isGuest": a fact\'s name is lowercase words joined by _')
  })
})

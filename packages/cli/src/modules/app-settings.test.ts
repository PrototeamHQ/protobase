import type { AppModule, AppSettingRequirement } from '@protobase/config'
import { expect, it } from 'vitest'
import { appSettingIssues } from './app-settings'
import { ModuleRequirementsError } from './requirements'

const make = (id: string, ...appSettings: AppSettingRequirement[]): AppModule => ({
  entry: 'module.ts', options: {}, appSettings,
  manifest: { package: 'fixtures', id, export: id, version: '1.0.0', protobase: '*', options: {} },
})

const check = (config: object, ...modules: AppModule[]) => appSettingIssues(modules, config, () => undefined)

it('requires an enabled setting when the module leaves the value open', () => {
  const module = make('signed', { path: 'auth', reason: 'Records belong to a signed-in user' })
  expect(check({}, module)).toMatchObject([{ found: 'missing', needed: { enabled: true } }])
  expect(check({ auth: false }, module)).toMatchObject([{ found: 'off', needed: { enabled: true } }])
  expect(check({ auth: {} }, module)).toEqual([])
})

it('requires a setting unless another is enabled, including when that setting is omitted', () => {
  const module = make('directory', {
    path: 'auth.people',
    reason: 'People need a directory in a single workspace',
    example: ['editor'],
    unless: { path: 'auth.organizations.enabled' },
  })
  expect(check({ auth: { organizations: { enabled: true } } }, module)).toEqual([])
  for (const auth of [{}, { organizations: { enabled: false } }]) {
    expect(check({ auth }, module)).toMatchObject([{
      path: 'auth.people',
      found: 'missing',
      steps: [
        'Add or update auth.people in protobase.config.ts with {"auth":{"people":["editor"]}}. Keep the other settings.',
        'Edit the requirement and the source that uses it in the local copy of fixtures/directory.',
      ],
    }])
    expect(check({ auth: { ...auth, people: ['editor'] } }, module)).toEqual([])
  }
})

it('checks conflicts only for conditions that match the app', () => {
  const reader = make('reader', { path: 'realtime.sqlSends', value: false, reason: 'Uses in-process channels' })
  const broadcaster = make('broadcaster', {
    path: 'realtime.sqlSends',
    reason: 'Broadcasts from SQL in English apps',
    when: { path: 'locale', value: 'en' },
  })
  expect(check({ locale: 'nl', realtime: { sqlSends: false } }, reader, broadcaster)).toEqual([])
  expect(check({ locale: 'en', realtime: { sqlSends: false } }, reader, broadcaster)).toMatchObject([
    { module: 'fixtures/reader', conflicts: [{ module: 'fixtures/broadcaster' }] },
    { module: 'fixtures/broadcaster', conflicts: [{ module: 'fixtures/reader' }] },
  ])
})

it('matches nested keys and exact scalars without reading out credentials or changing the app config', () => {
  const members = { resource: 'reviewers', channel: 'review_id', user: 'user_id' }
  const module = make('reviews', { path: 'realtime.relay.channels.reviews', reason: 'Only reviewers can receive updates', value: { members } })
  const config = { realtime: { relay: { apiKey: 'fixture-secret-key', channels: {
    reviews: { members, mentions: 'mentioned_users' }, another: {},
  } } } }
  expect(check(config, module)).toEqual([])
  const different = structuredClone(config)
  different.realtime.relay.channels.reviews.members.user = 'fixture-private-value'
  const issues = check(different, module)
  expect(issues).toMatchObject([{ found: 'different', needed: { value: { members } } }])
  const message = new ModuleRequirementsError(issues).message
  expect(message).toContain('found set to a different value')
  expect(message).toContain(JSON.stringify({ members }))
  expect(message).not.toContain('fixture-private-value')
  expect(JSON.stringify(issues)).not.toContain('fixture-private-value')
  expect(JSON.stringify(issues)).not.toContain('fixture-secret-key')
  expect(different.realtime.relay.channels.reviews.members.user).toBe('fixture-private-value')
})

it('requires arrays to match in full and in order', () => {
  const trusted = ['one.example', 'two.example']
  const module = make('files', { path: 'files.trustedHosts', reason: 'Hosts permitted for imports', value: trusted })
  expect(check({ files: { trustedHosts: [...trusted] } }, module)).toEqual([])
  expect(check({ files: { trustedHosts: [...trusted, 'three.example'] } }, module)).toMatchObject([{ found: 'different' }])
  expect(check({ files: { trustedHosts: [...trusted].reverse() } }, module)).toMatchObject([{ found: 'different' }])
})

it('names both modules with incompatible demands even when the app satisfies one', () => {
  const left = make('reader', { path: 'realtime', value: { processes: 'one' }, reason: 'Serve in one process' })
  const right = make('writer', { path: 'realtime', value: { processes: 'many' }, reason: 'Share between processes' })
  const issues = check({ realtime: { processes: 'one' } }, left, right)
  expect(issues).toMatchObject([
    { module: 'fixtures/reader', found: 'matches', conflicts: [{ module: 'fixtures/writer', path: 'realtime', needed: { value: { processes: 'many' } } }] },
    { module: 'fixtures/writer', found: 'different', conflicts: [{ module: 'fixtures/reader', path: 'realtime', needed: { value: { processes: 'one' } } }] },
  ])
  expect(new ModuleRequirementsError(issues).message).toContain('Conflicting requirement from fixtures/writer for realtime to contain {"processes":"many"}.')
  expect(issues[0]?.steps).toEqual(['Edit the requirement and the source that uses it in the local copy of fixtures/reader.'])
})

it('combines compatible constraints and detects contradictions at an overlapping path', () => {
  const reader = make('reader', { path: 'realtime', value: { sqlSends: false }, reason: 'Uses in-process channels' })
  const worker = make('worker', { path: 'realtime', value: { processes: 'one' }, reason: 'Runs in one process' })
  const broadcaster = make('broadcaster', { path: 'realtime.sqlSends', reason: 'Broadcasts from SQL' })
  const config = { realtime: { sqlSends: false, processes: 'one' } }
  expect(check(config, reader, worker)).toEqual([])
  expect(check(config, reader, worker, broadcaster)).toMatchObject([
    { module: 'fixtures/reader', conflicts: [{ module: 'fixtures/broadcaster' }] },
    { module: 'fixtures/broadcaster', conflicts: [{ module: 'fixtures/reader' }] },
  ])
})

import { describe, expect, it } from 'vitest'
import { resolveScopePath } from './scope-lookup'
import { scopeValue } from './scope-values'
import { models } from './testing/models'

const input = (root?: string) => ({ models, scope: { stack: [], ...(root !== undefined && { root }) }, params: new Set<string>(), mode: 'stored' as const })
const clock = { now: () => new Date('2026-12-20T13:30:05Z'), timeZone: 'Europe/Amsterdam' }

describe('@now and @local in a slot', () => {
  it('resolve at startup: @now anywhere, @local on a date or timestamp field only', () => {
    expect(resolveScopePath('@now.datetime', input())).toMatchObject({ ok: true, kind: 'data', variable: 'now' })
    expect(resolveScopePath('@local.datetime.sentAt', input('messages'))).toMatchObject({ ok: true, kind: 'moment', format: 'datetime' })
    expect(resolveScopePath('@local.date.sentOn', input('messages'))).toMatchObject({ ok: true, kind: 'moment' })
    expect(resolveScopePath('@local.time.body', input('messages'))).toMatchObject({ ok: false, message: expect.stringContaining('body is text') })
    expect(resolveScopePath('@local.time.sentOn', input('messages'))).toMatchObject({ ok: false, message: expect.stringContaining('has no time of day') })
    expect(resolveScopePath('@local.short.sentAt', input('messages'))).toMatchObject({ ok: true, kind: 'moment', format: 'short' })
    expect(resolveScopePath('@local.short.sentOn', input('messages'))).toMatchObject({ ok: false, message: expect.stringContaining('has no time of day') })
    expect(resolveScopePath('@local.date.sentAt', input())).toMatchObject({ ok: false })
    expect(resolveScopePath('@now.week', input())).toMatchObject({ ok: false })
    expect(resolveScopePath('@local.iso.sentAt', input('messages'))).toMatchObject({ ok: false })
  })

  it("fill in the reader's time zone", () => {
    const scope = { stack: [], root: { sentAt: '2026-07-01T22:00:00Z', sentOn: '2026-07-01' }, clock }
    expect(scopeValue(scope, '@now.date')).toBe('2026-12-20')
    expect(scopeValue(scope, '@now.time')).toBe('14:30')
    expect(scopeValue(scope, '@now.iso')).toBe('2026-12-20T14:30:05+01:00')
    expect(scopeValue(scope, '@local.datetime.sentAt')).toBe('2026-07-02 00:00')
    expect(scopeValue({ ...scope, clock: { ...clock, timeZone: 'America/New_York' } }, '@local.time.sentAt')).toBe('18:00')
    expect(scopeValue(scope, '@local.date.sentOn')).toBe('2026-07-01')
    expect(scopeValue(scope, '@now.short')).toBe('20 Dec, 14:30')
    expect(scopeValue(scope, '@local.short.sentAt')).toBe('2 Jul, 00:00')
  })
})

describe('@now and @local where they go', () => {
  it("fill an input's default and a link's values, but no read and no flow's call", async () => {
    const { pageProblems } = await import('./check-page')
    const { Input } = await import('./form-inputs')
    const { Dialog } = await import('./dialog')
    const { Link, Page, RecordCard } = await import('./blocks')
    const { treeFindings } = await import('./check-page')
    const { flowStepProblems } = await import('./flow-steps')
    const dialogTree = Dialog({ title: 'Snapshot', children: Input({ name: 'name', label: 'Name', defaultValue: 'Snapshot {{@now.date}} {{@now.time}}' }) })
    expect(treeFindings(dialogTree, { models, actions: () => new Set() }).problems).toEqual([])
    const page = Page({ title: 'x', children: RecordCard({ resource: 'messages', children: Link({ to: { kind: 'create', resource: 'messages', values: { body: 'Restore from {{@local.datetime.sentAt}}' } }, children: 'Restore' }) }) })
    expect(pageProblems({ name: 'x', title: 'x', tree: page }, { models, actions: () => new Set() })).toEqual([])
    const read = Page({ title: 'x', children: RecordCard({ resource: 'messages', filter: "sentOn = '{{@now.date}}'", children: 'x' }) })
    expect(pageProblems({ name: 'x', title: 'x', tree: read }, { models, actions: () => new Set() }).join('\n')).toMatch(/is no stored field of a record, so a read cannot take it/)
    expect(flowStepProblems([{ call: 'snapshot', body: { at: '{{@now.iso}}' } }], models.messages, [], () => true)[0]).toMatch(/give a dialog's input it as its defaultValue/)
  })
})

import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { buildRegistry } from '../registry'
import { requestAccess } from '../request-access'
import { withReaderValues } from './reader-values'

// A reader field with a read rule of its own: only a lead reads the margin, whatever else they read of the task
const leadOnly = (ctx: { user?: { roles?: readonly string[] } }) => (ctx.user?.roles ?? []).includes('lead')
const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().filterable(), title: f.text() })
  .primaryKey((r) => r.id)
  .reader('margin', { field: f.text().access({ read: leadOnly as never }), reads: (r) => [r.id], compute: (records) => records.map(() => 'secret margin') })

const registry = buildRegistry([tasks as never])
const deps = { accessOptions: {}, settingsResources: new Set<string>(), registry } as never
const accessOf = (roles: string[]) => requestAccess(deps, registry.find('tasks')!, { user: { id: 'u1', roles } } as never)

describe("a reader field's read rule", () => {
  it('keeps the field and its value from a caller the rule refuses', async () => {
    const member = await accessOf(['member'])
    expect(Object.keys(member.model.fields)).not.toContain('margin')
    expect(await withReaderValues(member, [{ id: 1, title: 'Plan' }], undefined as never)).toEqual([{ id: 1, title: 'Plan' }])
  })

  it('gives both to a caller it allows', async () => {
    const lead = await accessOf(['lead'])
    expect(Object.keys(lead.model.fields)).toContain('margin')
    expect(await withReaderValues(lead, [{ id: 1, title: 'Plan' }], undefined as never)).toEqual([{ id: 1, title: 'Plan', margin: 'secret margin' }])
  })
})

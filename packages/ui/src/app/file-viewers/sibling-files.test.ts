import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { nearestFirst, siblingFiles, siblingFilter, siblingStepFields } from './sibling-files'

const attachments = resource('attachments')
  .table('attachments')
  .fields({
    id: f.integer().readOnly().dbDefault(),
    task_id: f.relation('tasks').optional().filterable(),
    go_id: f.relation('gos').optional().filterable(),
    project: f.relation('projects').optional().filterable(),
    owner: f.relation('users').optional(),
    file: f.file(),
    preview: f.file().optional(),
  })
  .primaryKey((r) => r.id)
  .toModel()

const stored = (name: string) => ({ uri: `private://${name}`, name, type: 'image/png', url: `/files/${name}` })

describe('sibling files', () => {
  it('are the records pointing at every record this one points at, through filterable relations', () => {
    expect(siblingFilter(attachments, { id: 1, task_id: 7, project: null, owner: 'u1' })).toBe('task_id = 7')
    expect(siblingFilter(attachments, { id: 1, task_id: { id: 7, name: 'Fix' }, project: 'site' })).toBe('task_id = 7 AND project = "site"')
  })

  it('are read by each relation the field names in turn, nearest first, where the record has a value', () => {
    const record = { id: 1, task_id: 7, go_id: 3, project: 'site' }
    expect(siblingFilter(attachments, record, ['go_id', 'task_id'])).toBe('(go_id = 3) OR (task_id = 7)')
    expect(siblingFilter(attachments, { ...record, go_id: null }, ['go_id', 'task_id'])).toBe('task_id = 7')
    expect(siblingFilter(attachments, { id: 1, task_id: null, go_id: null }, ['go_id', 'task_id'])).toBeUndefined()
    expect(siblingStepFields(attachments, record, ['go_id', 'task_id'])).toEqual(['go_id', 'task_id'])
    expect(siblingStepFields(attachments, record)).toEqual(['task_id', 'go_id', 'project'])
  })

  it("put the record first, then the go's files before the task's, each in the order they were read", () => {
    const record = { id: 1, task_id: 7, go_id: 3 }
    const rows = [{ id: 5, task_id: 7, go_id: null }, { id: 4, task_id: 7, go_id: 3 }, { id: 2, task_id: 7, go_id: 9 }, { id: 6, task_id: 7, go_id: 3 }]
    expect(nearestFirst(attachments, record, rows, ['go_id', 'task_id']).map((row) => row.id)).toEqual([1, 4, 6, 5, 2])
  })

  it('are none outside the record when it points at nothing a list filters by', () => {
    expect(siblingFilter(attachments, { id: 1, task_id: null, project: null, owner: 'u1' })).toBeUndefined()
  })

  it("are every file of the records but the one shown, each once", () => {
    const shown = { ...stored('pr.report.json') }
    const records = [
      { id: 1, file: shown, preview: stored('cover.png') },
      { id: 2, file: stored('before.png'), preview: null },
      { id: 1, file: shown, preview: stored('cover.png') },
    ]
    expect(siblingFiles(attachments, records, shown).map((file) => file.name)).toEqual(['cover.png', 'before.png'])
    expect(siblingFiles(attachments, records, shown).map(({ key, field }) => `${key}?file=${field}`)).toEqual(['1?file=preview', '2?file=file'])
  })
})

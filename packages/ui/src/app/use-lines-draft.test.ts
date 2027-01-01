// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { choicesFilter } from './relation-choices'
import { useLinesDraft, type LinesTarget } from './use-lines-draft'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const model = resource('job_lines')
  .table('job_lines')
  .fields({ id: f.integer().readOnly().dbDefault(), job_id: f.relation('jobs').filterable(), position: f.integer().sortable(), phase_id: f.relation('phases').optional() })
  .primaryKey((r) => r.id)
  .position((r) => r.position, { within: (r) => r.job_id })
  .toModel()
const target: LinesTarget = { model, position: 'position', link: { field: 'job_id', value: '7' } }
const stored = [{ id: 1, job_id: 7, position: 1, phase_id: null }]

it("narrows the choices of a new line by the record it belongs to, as a stored line's, and writes that record once", () => {
  let draft!: ReturnType<typeof useLinesDraft>
  const Lines = () => {
    draft = useLinesDraft(target, stored)
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(Lines)))
  let added = ''
  act(() => void (added = draft.add()))
  const offered = (id: string) => choicesFilter({ filter: 'job_id = {{@form.job_id}}' }, (field) => draft.value(id, field))
  expect(offered(added)).toEqual({ filter: 'job_id = 7', waiting: false })
  expect(offered(added)).toEqual(offered('1'))
  act(() => draft.change(added, 'phase_id', '3'))
  expect(draft.plan().ops).toEqual([{ op: 'create', resource: 'job_lines', data: { phase_id: '3', job_id: '7', position: 2 } }])
  act(() => root.unmount())
})

import { expect, it } from 'vitest'
import { getActionTool, runActionTool } from './index'

it('exposes action tool definitions without a database', () => {
  const get = getActionTool()
  const run = runActionTool()

  expect(get.name).toBe('get_action')
  expect(get.annotations).toEqual({ readOnlyHint: true, openWorldHint: false })
  expect(run.name).toBe('run_action')
  expect(run.annotations).toEqual({ readOnlyHint: false, destructiveHint: true, openWorldHint: true })
  for (const tool of [get, run]) {
    expect(tool.description).toMatch(/\S/)
    expect(tool.parameters.required).toEqual(['resource', 'key', 'action'])
  }
})

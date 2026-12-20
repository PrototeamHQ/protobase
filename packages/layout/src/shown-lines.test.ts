import { describe, expect, it } from 'vitest'
import { Action, Card, Page } from './blocks'
import { page } from './page'
import { renderText } from './text/render-text'
import { shownProps, withShownLines } from './shown-lines'

describe("a block's shown texts as lines", () => {
  const restore = [{ when: '@action.restore.running', text: 'Restoring' }, { text: 'Restore' }]

  it('are the props a block shows as text', () => {
    expect(shownProps('Action')).toEqual(expect.arrayContaining(['label', 'title']))
    expect(shownProps('Page')).toEqual(['title', 'description'])
  })

  it('read as the first line that holds where the block draws', () => {
    const node = Action({ name: 'restore', label: restore })
    expect(withShownLines(node, { stack: [], state: (path) => path === '@action.restore.running' }).props.label).toBe('Restoring')
    expect(withShownLines(node, { stack: [], state: () => false }).props.label).toBe('Restore')
  })

  it('are taken by every shown text and checked as conditions, and read in the text form', () => {
    const actions = { actions: (a: Parameters<NonNullable<Parameters<typeof page>[2]>['actions'] & object>[0]) => [a.flow('restore', { label: 'Restore', steps: [{ call: 'restore' }] })] }
    expect(() => page('backups', Page({ title: [{ when: '@action.restore.running', text: 'Restoring…' }, { text: 'Backups' }], children: [Card({ title: 'Latest', children: Action({ name: 'restore', label: restore }) })] }), actions)).not.toThrow()
    expect(renderText(Page({ title: [{ when: '@action.restore.running', text: 'Restoring…' }, { text: 'Backups' }] }))).toContain('Backups')
  })
})

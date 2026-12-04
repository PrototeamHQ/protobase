import { describe, expect, it } from 'vitest'
import { Diff } from '../diff'
import { ReferenceManyField } from '../list-blocks'
import { renderText } from './render-text'

const patch = '--- a/README.md\n+++ b/README.md\n@@ -1,3 +1,3 @@\n # Invoices\n-```sh\n+````sh\n bun install\n'
const options = { record: { patch, empty: '', none: null } }

describe('Diff as text', () => {
  it('fences the patch as a diff block', () => {
    expect(renderText(Diff({ source: 'patch' }), { record: { patch: '@@ -1 +1 @@\n-a\n+b\n' } })).toBe('```diff\n@@ -1 +1 @@\n-a\n+b\n```')
  })

  it('keeps a patch holding backtick fences inside its own, longer fence', () => {
    expect(renderText(Diff({ source: 'patch' }), options)).toBe(`\`\`\`\`\`diff\n${patch.slice(0, -1)}\n\`\`\`\`\``)
  })

  it('shows emptyText for an empty field, and nothing without it or without a record', () => {
    expect(renderText(Diff({ source: 'empty', emptyText: 'No changes' }), options)).toBe('No changes')
    expect(renderText(Diff({ source: 'none' }), options)).toBe('')
    expect(renderText(Diff({ source: 'patch' }))).toBe('')
  })

  it('lists its notes after the patch: where each is, who wrote it and what it says', () => {
    const notes = { path: 'file', line: 'at_line', side: 'side', author: 'author', text: 'body' }
    const comments = [
      { file: 'README.md', at_line: 2, side: 'new', author: 'Ada', body: 'Use *four* backticks.\nSee the guide.' },
      { file: 'README.md', at_line: 2, side: 'old', author: null, body: 'Was three.' },
    ]
    const tree = ReferenceManyField({ reference: 'comments', target: 'change_id', children: Diff({ source: 'patch', notes }) })
    expect(renderText(tree, { record: { id: 1, patch: '@@ -1 +1 @@\n-a\n+b\n' }, records: () => comments })).toBe(
      '```diff\n@@ -1 +1 @@\n-a\n+b\n```\n\n- `README.md:2` **Ada**: Use \\*four\\* backticks.\n  See the guide.\n- `README.md:2` (old): Was three.',
    )
  })
})

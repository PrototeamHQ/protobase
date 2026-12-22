import { describe, expect, it } from 'vitest'
import { followedChanges } from './use-frame-changes'

describe('followedChanges', () => {
  it('follows the declared resources the caller has as live, and nothing else', () => {
    const resources = { tasks: { live: true }, notes: {}, waits: { live: { reads: ['tasks'] } } }
    expect(followedChanges(['waits', 'tasks', 'notes', 'secrets'], resources)).toBe('tasks,waits')
    expect(followedChanges(undefined, resources)).toBe('')
  })
})

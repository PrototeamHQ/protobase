import { describe, expect, it } from 'vitest'
import { checkSessionFacts } from './check-session-facts'

describe('checkSessionFacts', () => {
  it('passes conditions that read declared facts, at any depth', () => {
    expect(() => checkSessionFacts([{ at: 'Page "home"', config: { type: 'Show', props: { when: '@session.guest = true' }, children: [{ props: { when: "@session.plan = 'free'" } }] } }], new Set(['guest', 'plan']))).not.toThrow()
  })

  it('names each part whose conditions read a fact nobody declares', () => {
    const parts = [{ at: 'View "tasks"', config: { actions: [{ when: '@session.gest = true' }] } }]
    expect(() => checkSessionFacts(parts, new Set(['guest']))).toThrow('View "tasks": @session.gest is no session fact the app or its plugins declare (they declare guest)')
    expect(() => checkSessionFacts(parts, new Set())).toThrow(/declare$/m)
  })
})

import { describe, expect, it } from 'vitest'
import { Show, Text, shell, type CallerAccess } from '@protobase/layout'
import { callerShell } from './caller-shell'

const model = shell({
  topBar: Show({ when: '@session.guest = true', children: Text({ children: 'Guest' }) }),
  actions: (a) => [
    a.flow('keep_app', { label: 'Keep this app', when: '@session.guest = true', steps: [{ call: 'keep-app', name: 'claim' }, { go: '{{@data.claim.url}}' }] }),
    a.link('help', { label: 'Help', href: 'https://help.example.com', when: '@user.roles:"member"' }),
  ],
}).toShellModel()

const access = (facts: Record<string, boolean>, roles: string[], functions: (name: string) => boolean = (name) => name === 'keep-app'): CallerAccess => ({ models: {}, permissions: {}, actions: () => new Set(), functions, reader: { roles, facts } })

describe('callerShell', () => {
  it('keeps what holds for the caller, without the conditions it decided', () => {
    const shown = callerShell(model, access({ guest: true }, ['member']))
    expect(shown?.actions?.map((action) => action.name)).toEqual(['keep_app', 'help'])
    expect(shown?.actions?.[0]).not.toHaveProperty('when')
    expect(shown?.topBar?.[0]?.tree.children).toHaveLength(1)
  })

  it('leaves out an action whose condition fails, and a flow whose function the caller may not call', () => {
    expect(callerShell(model, access({ guest: false }, ['member']))?.actions?.map((action) => action.name)).toEqual(['help'])
    expect(callerShell(model, access({ guest: true }, ['member'], () => false))?.actions?.map((action) => action.name)).toEqual(['help'])
  })

  it('is nothing when nothing is left', () => {
    expect(callerShell(shell({ actions: (a) => [a.link('help', { label: 'Help', href: 'https://help.example.com', when: '@user.roles:"member"' })] }).toShellModel(), access({}, []))).toBeUndefined()
  })
})

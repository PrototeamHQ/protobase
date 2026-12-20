import { describe, expect, it } from 'vitest'
import { switchStepProblems } from './switch-steps'

describe('switch steps', () => {
  const steps = [{ switchOrganization: '{{organization_id}}' }, { go: '/apps/{{app_id}}' }]

  it('run in an app with organizations', () => {
    expect(switchStepProblems(steps, true)).toEqual([])
  })

  it('stop startup in one without, which has none to switch to', () => {
    expect(switchStepProblems(steps, false)).toEqual(["step 1: switches the organization, but the app's sign-in has no organizations"])
  })
})

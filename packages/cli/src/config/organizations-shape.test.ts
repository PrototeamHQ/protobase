import { describe, expect, it } from 'vitest'
import { currentOrganizations } from './organizations-shape'

describe('currentOrganizations', () => {
  it('turns organizations on for the shapes a Protobase before 0.130 took', () => {
    expect(currentOrganizations(true)).toEqual({ enabled: true })
    expect(currentOrganizations({ create: 'everyone', invitationDays: 3 })).toEqual({ enabled: true, create: 'everyone', invitationDays: 3 })
  })

  it('leaves the current shape, none and a value no release took as they are', () => {
    const current = { enabled: false, default: { id: 'main', name: 'Main', slug: 'main' } }
    expect(currentOrganizations(current)).toBe(current)
    expect(currentOrganizations(undefined)).toBeUndefined()
    expect(currentOrganizations(false)).toBe(false)
  })
})

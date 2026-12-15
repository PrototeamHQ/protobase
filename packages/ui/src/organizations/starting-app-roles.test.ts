import { describe, expect, it } from 'vitest'
import { startingAppRoles } from './starting-app-roles'

describe('startingAppRoles', () => {
  it('starts with the app roles the app names for invitations', () => {
    expect(startingAppRoles(['participant', 'reader'], new Set(['participant', 'reader', 'moderator']))).toEqual(['participant', 'reader'])
  })

  it('leaves out those the inviter may not give', () => {
    expect(startingAppRoles(['participant', 'moderator'], new Set(['participant']))).toEqual(['participant'])
  })

  it('starts with none when the app names none', () => {
    expect(startingAppRoles(undefined, new Set(['participant']))).toEqual([])
  })
})

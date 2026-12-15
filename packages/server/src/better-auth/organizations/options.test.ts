import { describe, expect, it } from 'vitest'
import { resolveOrganizations } from './options'
import { roleDefinitions } from './role-definitions'

const definitions = roleDefinitions({ participant: 'Participant', moderator: 'Moderator' }, { organizations: true })

describe('invitationAppRoles', () => {
  it('gives an invitation no app roles unless the app names them', () => {
    expect(resolveOrganizations({}, definitions).invitationAppRoles).toEqual([])
  })

  it('keeps the app roles the app names, each once', () => {
    expect(resolveOrganizations({ invitationAppRoles: ['participant', 'moderator', 'participant'] }, definitions).invitationAppRoles).toEqual(['participant', 'moderator'])
  })

  it('refuses a role a member cannot hold', () => {
    expect(() => resolveOrganizations({ invitationAppRoles: ['admin'] }, definitions)).toThrow('organizations.invitationAppRoles names "admin", which a member cannot hold: participant, moderator')
    expect(() => resolveOrganizations({ invitationAppRoles: ['nobody'] }, definitions)).toThrow('names "nobody"')
  })
})

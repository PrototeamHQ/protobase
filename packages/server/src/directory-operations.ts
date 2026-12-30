export const hasUsers: typeof import('./better-auth/users').hasUsers = async (...args) =>
  (await import('./better-auth/users')).hasUsers(...args)

export const createUser: typeof import('./better-auth/users').createUser = async (...args) =>
  (await import('./better-auth/users')).createUser(...args)

export const listUsers: typeof import('./better-auth/users').listUsers = async (...args) =>
  (await import('./better-auth/users')).listUsers(...args)

export const deleteUser: typeof import('./better-auth/users').deleteUser = async (...args) =>
  (await import('./better-auth/users')).deleteUser(...args)

export const setUserRole: typeof import('./better-auth/users').setUserRole = async (...args) =>
  (await import('./better-auth/users')).setUserRole(...args)

export const setUserBanned: typeof import('./better-auth/users').setUserBanned = async (...args) =>
  (await import('./better-auth/users')).setUserBanned(...args)

export const addAppRoleToOwners: typeof import('./better-auth/organizations/host').addAppRoleToOwners = async (...args) =>
  (await import('./better-auth/organizations/host')).addAppRoleToOwners(...args)

export const addMember: typeof import('./better-auth/organizations/host').addMember = async (...args) =>
  (await import('./better-auth/organizations/host')).addMember(...args)

export const createOrganization: typeof import('./better-auth/organizations/host').createOrganization = async (...args) =>
  (await import('./better-auth/organizations/host')).createOrganization(...args)

export const listOrganizations: typeof import('./better-auth/organizations/host').listOrganizations = async (...args) =>
  (await import('./better-auth/organizations/host')).listOrganizations(...args)

export const organizationByKey: typeof import('./better-auth/organizations/host').organizationByKey = async (...args) =>
  (await import('./better-auth/organizations/host')).organizationByKey(...args)

export const isMemberByEmail: typeof import('./better-auth/organizations/host').isMemberByEmail = async (...args) =>
  (await import('./better-auth/organizations/host')).isMemberByEmail(...args)

export const removeMember: typeof import('./better-auth/organizations/host').removeMember = async (...args) =>
  (await import('./better-auth/organizations/host')).removeMember(...args)

export const setMemberRoles: typeof import('./better-auth/organizations/host').setMemberRoles = async (...args) =>
  (await import('./better-auth/organizations/host')).setMemberRoles(...args)

export const addEveryUser: typeof import('./better-auth/organizations/add-every-user').addEveryUser = async (...args) =>
  (await import('./better-auth/organizations/add-every-user')).addEveryUser(...args)

export const issueToken: typeof import('./better-auth/tokens').issueToken = async (...args) =>
  (await import('./better-auth/tokens')).issueToken(...args)

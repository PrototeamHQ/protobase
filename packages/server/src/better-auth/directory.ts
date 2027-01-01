import type { AdminAuth } from './create-auth'

/** The roles this auth instance allows, `admin` first. */
export const roleChoices = (auth: AdminAuth) => [...auth.roles]

/** The users a page of `listUsers` holds when it is not told. */
export const usersPageSize = 500

/** The organizations a page of `listOrganizations` holds when it is not told. */
export const organizationsPageSize = 100

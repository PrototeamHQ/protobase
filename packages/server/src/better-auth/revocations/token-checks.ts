import type { StoreSql } from '../store/store-sql'
import { revocationList, type RevocationList } from './revocation-list'
import { readRevocations } from './revocation-reads'

/** `auth.tokens` in `protobase.config.ts`: how a request's token from the app's own sign-in is checked. */
export type TokenCheckOptions = {
  /**
   * `'revocations'`, the default: the token is trusted with its claims, checked against this instance's copy of the
   * token revocations, read about every second, so a request reads nothing of the store for its sign-in and a
   * sign-out, a ban or a changed role ends the token within about a second. `'database'`: every request reads the
   * session, the user and their membership, so a change ends the token at once.
   */
  check?: 'revocations' | 'database'
  /** Roles whose tokens are checked in the database whatever `check` says, such as `['admin']`. Default none. */
  databaseRoles?: readonly string[]
}

/** The resolved `auth.tokens`, with this instance's copy of the revocations. */
export type TokenChecks = { check: 'revocations' | 'database'; databaseRoles: readonly string[]; revocations: RevocationList }

/** `auth.tokens` resolved, its copy of the revocations read from the store when a check first asks. */
export const tokenChecks = (options: TokenCheckOptions = {}, store: () => Promise<StoreSql>, report: (error: unknown) => void = (error) => console.error(error)): TokenChecks => {
  const check = options.check ?? 'revocations'
  if (check !== 'revocations' && check !== 'database') throw new Error(`auth.tokens.check is "${String(check)}": it takes 'revocations' or 'database'`)
  return { check, databaseRoles: options.databaseRoles ?? [], revocations: revocationList({ read: async (cursor) => readRevocations(await store(), cursor), report }) }
}

/** Whether a token with these roles is checked in the database: always with `check: 'database'`, else for `databaseRoles`. */
export const checksDatabase = (checks: Pick<TokenChecks, 'check' | 'databaseRoles'>, roles: readonly string[]) =>
  checks.check === 'database' || roles.some((role) => checks.databaseRoles.includes(role))

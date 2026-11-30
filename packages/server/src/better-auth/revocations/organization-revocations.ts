import { keptMarginSeconds } from './revocation-names'

/**
 * A deleted organization, by its id, and when its deletion was first seen committed, in seconds since the epoch, by the
 * database's clock: the time of the read while the cleanup has not seen it yet.
 */
export type DeletedOrganization = { key: string; deletedAt: number }

/**
 * Whether a token naming `organizationId`, issued at `issuedAt` (its `iat`), was issued before that organization was
 * deleted. A deleted organization gives no new token, so only one made again under the same id, as by SQL, has tokens
 * issued after; those are refused as well for `keptMarginSeconds` after the deletion, the margin for the app's clock,
 * which sets `iat`, against the database's. A token without `iat` naming a deleted organization is refused.
 */
export const organizationRevoked = (deleted: ReadonlyMap<string, number>, organizationId: string | undefined, issuedAt: number | undefined) => {
  if (organizationId === undefined) return false
  const deletedAt = deleted.get(organizationId)
  if (deletedAt === undefined) return false
  return issuedAt === undefined || issuedAt < deletedAt + keptMarginSeconds
}

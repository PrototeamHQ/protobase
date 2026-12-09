import { sql, type Kysely } from 'kysely'
import { keptNames } from '../organizations/kept-organizations'
import type { DefaultOrganization } from '../organizations/options'
import { statementsSql } from './migration-sql'
import { defaultId, defaultMade, defaultSlugCheck } from './steps/organizations/default-organization-sql'
import type { Had } from './steps/render'
import { migrationNames } from './steps/step'
import type { StoreNames } from './store-names'

// The default organization of a store whose organizations step 3 made none in, as one a Protobase before 0.130 turned
// them on in, which had no default: made once the config names one, without the members or the tokens' organization
// that step 3 writes only as organizations turn on for the first time.

// The store's names with organizations' tables, which they keep while off.
const organizationNames = (names: StoreNames) => migrationNames({ ...names, names: keptNames(names.names) })

/** The SQL that makes the default organization where the store lacks it, its slug checked first. */
export const missingDefaultSql = (names: StoreNames, organization: DefaultOrganization) => {
  const migration = organizationNames(names)
  return `-- The default organization, which organizations were on without: made where the store lacks it.\n${statementsSql([defaultSlugCheck(migration, organization), defaultMade(migration, organization)])}`
}

/**
 * `missingDefaultSql` for a store that applied organizations step 3 and lacks the default organization the config
 * names, on or off; none otherwise.
 */
export const missingDefault = async (db: Kysely<any>, names: StoreNames, had: Had, organization: DefaultOrganization | undefined) => {
  if (!organization || !had('organizations', 3, 'organizations')) return []
  const migration = organizationNames(names)
  const table = migration.table('organization')
  const [found] = (await sql<{ made: boolean }>`select exists (select from ${table} where id = ${defaultId(migration, organization)}) as made`.execute(db)).rows
  return found?.made ? [] : [missingDefaultSql(names, organization)]
}

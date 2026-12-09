import { sql, type Kysely } from 'kysely'
import { keptNames } from '../organizations/kept-organizations'
import type { DefaultOrganization } from '../organizations/options'
import { ddl } from './ddl'
import { statementsSql } from './migration-sql'
import type { Had } from './steps/render'
import { migrationNames, type MigrationNames } from './steps/step'
import type { StoreNames } from './store-names'

// The default organization of a store whose organizations step 3 made none in, as one a Protobase before 0.130 turned
// them on in, which had no default: made once the config names one, without the members or the tokens' organization
// that step 3 writes only as organizations turn on for the first time.

/** The check that refuses a default organization whose slug another organization of the store has. */
export const defaultSlugCheck = ({ table, idRef }: MigrationNames, { id, slug }: DefaultOrganization) => {
  const organization = table('organization')
  const o = organization.columns
  return ddl`do $check$
begin
  if exists (select from ${organization} where ${o.slug} = ${sql.lit(slug)} and id <> cast(${sql.lit(id)} as ${idRef})) then
    raise exception 'The auth store has an organization with the slug % under another id than the default organization''s, %: give organizations.default the id of that organization, or another slug.', ${sql.lit(slug)}, ${sql.lit(id)};
  end if;
end
$check$`
}

/** The default organization's id, as the store's ids are typed. */
export const defaultId = ({ idRef }: MigrationNames, { id }: DefaultOrganization) => ddl`cast(${sql.lit(id)} as ${idRef})`

/** The statement that makes the default organization where the store lacks it. */
export const defaultMade = (names: MigrationNames, organization: DefaultOrganization) => {
  const table = names.table('organization')
  const o = table.columns
  const id = defaultId(names, organization)
  return ddl`insert into ${table} (id, ${o.name}, ${o.slug}, ${o.created_at})
select ${id}, ${sql.lit(organization.name)}, ${sql.lit(organization.slug)}, now()
where not exists (select from ${table} where id = ${id})`
}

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

import { sql } from 'kysely'
import type { DefaultOrganization } from '../../../organizations/options'
import { ddl } from '../../ddl'
import type { MigrationNames } from '../step'

// The statements that make the default organization, which step 3 writes, and `missingDefault` once a config names it
// for a store step 3 made none in.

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

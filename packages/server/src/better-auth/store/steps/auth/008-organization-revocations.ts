import { tableId } from '../../../names/identifiers'
import { revocationRoutine, revocationTriggers } from '../../../revocations/revocation-names'
import { ddl } from '../../ddl'
import type { Step } from '../step'

/**
 * The token revocations by organization: one entry for each deleted organization, which refuses every token naming it
 * that was issued before the deletion (`revocations/organization-revocations.ts`), such as that of someone with a global
 * role who entered it without being a member. Its members' tokens end through their memberships, which go with it. An
 * entry by organization has no user, session or revision, so those columns take a null from this step on.
 */
export const organizationRevocations: Step = {
  step: 8,
  version: 21,
  name: 'organization_revocations',
  title: 'The token revocations by organization, and the trigger that writes them as organizations are deleted',
  tables: [],
  statements: ({ table }) => {
    const revocation = table('token_revocation')
    const r = revocation.columns
    return [
      ddl`alter table ${revocation} alter column ${r.user_id} drop not null`,
      ddl`alter table ${revocation} alter column ${r.rev} drop not null`,
      ddl`alter table ${revocation} add column ${r.organization_id} text`,
    ]
  },
  adds: {
    // Written again when organizations come back on after their tables were archived, as for the member table's.
    organizations: ({ table }) => {
      const revocation = table('token_revocation')
      const r = revocation.columns
      const organization = table('organization')
      const fn = tableId(revocation.schema, revocationRoutine(revocation.name, revocationTriggers.organization))
      const trigger = revocationRoutine(revocation.name, revocationTriggers.organization)
      return [
        // For each statement, as an organization deleted with others, one batch.
        ddl`create or replace function ${fn}() returns trigger language plpgsql as $$
begin
  insert into ${revocation} (${r.organization_id}, ${r.revoked_at}) select gone.id::text, pg_catalog.clock_timestamp() from gone;
  return null;
end
$$`,
        ddl`drop trigger if exists ${trigger} on ${organization}`,
        ddl`create trigger ${trigger} after delete on ${organization} referencing old table as gone for each statement execute function ${fn}()`,
      ]
    },
  },
}

import { sql } from 'kysely'
import { forbidden } from '../../problem'
import type { Session, TenantValue } from '../../types'
import type { AdminAuth } from '../create-auth'
import { acceptTokenSignIn } from '../device-sign-in'
import { holdingSid } from '../ended-sids'
import type { Grant } from '../mcp/grant-reference'
import { mcpScope } from '../mcp/mcp-plugins'
import { startingOrganization } from '../organizations/session-organization'
import type { AuthContext } from '../organizations/store'
import { setupRefusal } from '../policy-plugin'
import { readSignInPolicy } from '../policy-store'
import { sessionRoles } from '../roles/session-role'
import { secondStepSeconds } from '../second-step-notes'
import { sessionSignIn } from '../session-sign-in'
import { policyRefusal } from '../sign-in-enforcement'
import { effectiveSignInPolicy } from '../sign-in-policy'
import { deviceAccessRevision, deviceSecurity } from '../revocations/revocation-reads'
import { storeSqlOf } from '../store/store-sql'
import { checkUserStanding } from '../token-standing'
import { digest, type DeviceProof, type DeviceRequest } from './proof'
import { mcpDeviceRevision } from './security-revision'

const denied = () => forbidden('device-refused', 'This MCP device cannot sign in. Connect a new device.')

type Decision = { access: Grant & { revision: string | null }; challenge: string | null; expired: boolean; confirmed: Date | null; expires: Date }
type Admission = { pending: string } | { session: Session }

/** Choose the single role and organization a fresh phone sign-in would get. */
const initialAccess = async (context: AuthContext, user: { id: string; lastRole?: string; role?: string; lastOrganizationId?: string }, organization?: string) => {
  const orgs = context.hasPlugin('organization')
  if (!orgs && organization) throw denied()
  const activeOrganizationId = orgs ? organization ?? await startingOrganization(context.adapter, user) : undefined
  const { active } = await sessionRoles(context, { user, session: { activeOrganizationId } })
  if (!active) throw denied()
  return { role: active, organization: activeOrganizationId }
}

/** No token or browser session is created. The account link and the decision commit together. */
export const admitDevice = async (auth: AdminAuth, context: AuthContext, request: DeviceRequest, proof: DeviceProof, consume: () => Promise<boolean>, tenant?: TenantValue): Promise<Admission> => {
  const { provider, operation, organization } = request
  const accepted = await acceptTokenSignIn(context, provider, true, proof, consume)
  if (!accepted || (auth.organizations && tenant !== undefined && tenant !== organization)) throw denied()
  const { user, account, secondStep } = accepted
  if (operation === 'enroll' ? account || proof.email?.toLowerCase() !== user.email.toLowerCase() : !account) throw denied()
  const policy = effectiveSignInPolicy((await readSignInPolicy(context.adapter, auth.signInPolicy, true)).policy, { mail: auth.mail })
  if (policyRefusal(policy, { path: '/sign-in/social', body: { provider }, platformProviders: [provider] })) throw denied()
  const setup = await setupRefusal(context, user, policy, [provider])
  const id = digest([proof.iss, proof.sub])
  const binding = digest([provider, proof.aud, proof.workspace, proof.sid, proof.person, proof.client, proof.deadline, organization ?? null, tenant ?? null])
  const store = storeSqlOf(context)
  const device = store.table('mcp_device')
  const d = device.columns
  const local = store.table('user')
  const u = local.columns
  const link = store.table('account')
  const a = link.columns
  const refused = store.table('refused_account')
  const r = refused.columns
  const pin = (await auth.pinnedOrganization())?.id
  const standing = ({ role, organization: organizationId }: Grant) =>
    checkUserStanding(context, { userId: user.id, roles: role ? [role] : [], organizationId }, Boolean(auth.organizations), new Date(), pin)
  const original = operation === 'enroll' ? await mcpDeviceRevision(auth, user.id) : null
  const revisions = store.table('token_revision')
  const { rows: [current] } = await sql<{ revision: string | null; access: Decision['access'] | null }>`
    select r.${revisions.columns.access_rev}::text as revision, d.${d.access} as access
    from ${revisions} r left join ${device} d on d.id = ${id} and d.${d.user_id} = ${user.id} where r.id = ${user.id}`.execute(store.db)
  if (!current) throw denied()
  const next = current.access?.revision === current.revision ? current.access : { ...await initialAccess(context, user, organization), revision: current.revision }
  if (operation === 'enroll') await standing(next)
  const decision = await holdingSid(context, sessionSignIn(provider, proof), async (trx, _, ended) => {
    if (ended) throw denied()
    if (operation === 'enroll') {
      // The subject survives deletion of either foreign key. Never recreate a spent link by matching email.
      const expires = new Date(Math.min(proof.deadline, proof.iat + context.sessionConfig.expiresIn) * 1000)
      const { rows } = await sql`insert into ${device} (id, ${d.user_id}, ${d.provider_id}, ${d.sid}, ${d.binding}, ${d.security}, ${d.access}, ${d.device_name}, ${d.expires_at})
        values (${id}, ${user.id}, ${provider}, ${proof.sid}, ${binding}, ${original}, ${JSON.stringify(next)}, ${proof.device_name ?? null}, ${expires})
        on conflict (id) do nothing returning id`.execute(trx)
      if (!rows.length) throw denied()
      await sql`with linked as (
        insert into ${link} (id, ${a.provider_id}, ${a.account_id}, ${a.user_id}, ${a.created_at}, ${a.updated_at})
        values (${store.newId}, ${provider}, ${proof.sub}, ${user.id}, now(), now()) returning id
      ) update ${device} set ${d.account_id} = linked.id from linked where ${device}.id = ${id}`.execute(trx)
    }
    const { rows } = await sql<Decision>`select d.${d.access} as access, d.${d.challenge} as challenge, d.${d.confirmed_at} as confirmed, d.${d.expires_at} as expires,
        d.${d.challenge_expires_at} <= clock_timestamp() as expired
      from ${device} d join ${link} a on a.id = d.${d.account_id} and a.${a.user_id} = d.${d.user_id}
      join ${local} u on u.id = d.${d.user_id}
      where d.id = ${id} and d.${d.binding} = ${binding} and d.${d.user_id} = ${user.id} and d.${d.security} = ${deviceSecurity(store, user.id)}
        and a.${a.provider_id} = ${provider} and a.${a.account_id} = ${proof.sub}
        and u.${u.email} = ${user.email} and u.${u.email_verified} and coalesce(u.${u.two_factor_enabled}, false) = ${secondStep}
        and u.${u.role} is not distinct from ${user.role ?? null} and ${deviceAccessRevision(store, user.id)} is not distinct from ${next.revision}
        and not exists (select 1 from ${refused} where ${r.provider_id} = ${provider} and ${r.account_id} = ${proof.sub})
      for update of d`.execute(trx)
    const row = rows[0]
    if (!row || row.expires <= new Date() || proof.exp * 1000 <= Date.now()) throw denied()
    // A role or membership change also invalidates a challenge or second step under the old authority.
    if (row.access.revision !== next.revision) {
      if (request.operation === 'complete') throw denied()
      row.access = next
      row.challenge = null
      row.confirmed = null
      await sql`update ${device} set ${d.access} = ${JSON.stringify(next)}, ${d.challenge} = null, ${d.confirmed_at} = null where id = ${id}`.execute(trx)
    }
    if (request.operation === 'complete') {
      if (row.challenge !== request.challenge || row.expired || setup || (secondStep && !row.confirmed)) throw denied()
      await sql`update ${device} set ${d.challenge} = null where id = ${id}`.execute(trx)
      row.challenge = null
    } else if (row.challenge ? row.expired : setup || (secondStep && !row.confirmed)) {
      row.challenge = crypto.randomUUID()
      await sql`update ${device} set ${d.challenge} = ${row.challenge}, ${d.confirmed_at} = null,
        ${d.challenge_expires_at} = clock_timestamp() + ${secondStepSeconds} * interval '1 second' where id = ${id}`.execute(trx)
    }
    return row
  })
  const { role, organization: organizationId } = decision.access
  const roles = role ? [role] : []
  const orgRole = await standing(decision.access)
  if (decision.challenge) return { pending: decision.challenge }
  return { session: {
    user: { id: user.id, email: user.email, roles },
    ...(organizationId ? { tenant: organizationId, organization: { id: organizationId, ...(orgRole && { role: orgRole }) } } : { tenant }),
    client: { id: proof.sub, scopes: [mcpScope], expiresAt: proof.exp },
  } }
}

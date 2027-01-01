import { sql } from 'kysely'
import type { StoreSql } from '../better-auth/store/store-sql'
import { inOrganization } from '../organization-scope/sign-in-organization'
import type { SharedSenderReader, SharedSenderRow } from './sender-store'

export type { SharedSenderReader, SharedSenderRow }

type Reach = {
  /** Whether the app has organizations: then only addresses shared in the caller's active organization are in reach. */
  organizations: boolean
  /** The app's verifiers, whose proofs count. */
  verifiers: readonly string[]
}

/**
 * The shared addresses in SQL, on the auth store: one query, joined with the owner's account and, with `organizations`,
 * restricted to addresses explicitly shared in the caller's active organization while both owner and caller belong to
 * it. Its rows carry no state: `sharedState` derives it, as for the owner's own addresses.
 */
export const sharedSenderReader =
  (store: () => Promise<StoreSql>, { organizations, verifiers }: Reach): SharedSenderReader =>
  async (userId, id, organizationId) => {
    // With organizations enabled, a caller outside an active organization can never reach any shared sender.
    if (organizations && !organizationId) return []
    const s = await store()
    const sender = s.table('mail_sender')
    const c = sender.columns
    const account = s.table('account')
    const a = account.columns
    const verification = s.table('mail_sender_verification')
    const v = verification.columns
    const member = organizations ? s.table('member') : undefined
    const proved =
      verifiers.length === 0
        ? sql`null::timestamptz`
        : sql`(select max(${v.settled_at}) from ${verification} where ${v.sender_id} = ${sender}.id and ${v.verifier} = any(${[...verifiers]}::text[]) and ${v.state} = 'verified' and ${v.valid_until} > now())`
    const inReach = member
      ? sql`and ${sender}.${c.shared_organization_id} = ${organizationId}
  and exists (select 1 from ${member} where ${member}.${member.columns.organization_id} = ${organizationId} and ${member}.${member.columns.user_id} = ${userId})
  and exists (select 1 from ${member} where ${member}.${member.columns.organization_id} = ${organizationId} and ${member}.${member.columns.user_id} = ${sender}.${c.user_id})`
      : sql``
    const named = id === undefined ? sql`` : sql`and ${sender}.id = ${id}`
    const query = sql<SharedSenderRow>`select ${sender}.id, ${sender}.${c.user_id} as "userId", ${sender}.${c.connection_id} as "connectionId", ${sender}.${c.address} as address,
  ${sender}.${c.name} as name, ${sender}.${c.shared_at} as "sharedAt", ${sender}.${c.shared_organization_id} as "sharedOrganizationId", ${sender}.${c.signature} as signature, false as "isDefault", ${sender}.${c.created_at} as "createdAt",
  ${sender}.${c.typed_at} as "typedAt", ${sender}.${c.listed_at} as "listedAt", ${sender}.${c.provider_state} as "providerState",
  ${sender}.${c.provider_state_read_at} as "providerStateReadAt", ${sender}.${c.removed_at} as "removedAt",
  case when ${account}.id is null then null else json_build_object('id', ${account}.id, 'providerId', ${account}.${a.provider_id}, 'scope', ${account}.${a.scope}, 'createdAt', ${account}.${a.created_at}) end as account,
  ${proved} as "provedAt"
from ${sender}
left join ${account} on ${account}.id = ${sender}.${c.connection_id} and ${account}.${a.user_id} = ${sender}.${c.user_id}
where ${sender}.${c.shared_at} is not null and ${sender}.${c.user_id} <> ${userId} ${named} ${inReach}
order by ${sender}.${c.created_at}, ${sender}.${c.address_key}, ${sender}.id`
    const { rows } = await (member ? inOrganization(organizationId!, () => query.execute(s.db)) : query.execute(s.db))
    return rows.map((row) => ({ ...row, account: row.account && { ...row.account, createdAt: new Date(row.account.createdAt) } }))
  }

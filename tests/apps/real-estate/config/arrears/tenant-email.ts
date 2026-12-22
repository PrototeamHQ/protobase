import { sql } from 'kysely'
import type { ReaderCompute } from '@protobase/schema'

/**
 * The address of each arrears row's primary tenant, for the reminder to go to, in one query for the whole page; empty
 * for a lease without one. The rows are those the reader may read, in their organization, and whoever reads arrears
 * may read the tenants of its leases.
 */
export const tenantEmail: ReaderCompute<string> = async (rows, { db }) => {
  const leases = rows.map((row) => String(row.lease_id))
  if (leases.length === 0) return []
  const { rows: found } = await sql<{ lease_id: string; email: string }>`
    select lt.lease_id::text as lease_id, t.email
    from leasing.lease_tenants lt join leasing.tenants t on t.id = lt.tenant_id
    where lt.role = 'primary' and lt.lease_id in (${sql.join(leases.map((id) => sql`${id}::bigint`))})
  `.execute(db)
  const emails = new Map(found.map((row) => [row.lease_id, row.email]))
  return leases.map((id) => emails.get(id))
}

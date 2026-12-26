import { ddl } from '../../ddl'
import type { Step } from '../step'

/** One decision per provider subject. Deleting its account leaves a spent subject, even after user deletion. */
export const mcpDevices: Step = {
  step: 2,
  version: 26,
  name: 'mcp_devices',
  title: 'The local sign-in decision for each MCP device',
  tables: ['mcp_device'],
  statements: ({ table, idRef, user }) => {
    const device = table('mcp_device')
    const d = device.columns
    return [
      ddl`create table ${device} (
  id text primary key,
  ${d.account_id} ${idRef} unique references ${table('account')} (id) on delete set null,
  ${d.user_id} ${idRef} references ${user} (id) on delete set null,
  ${d.provider_id} text not null,
  ${d.sid} text not null,
  ${d.binding} text not null,
  ${d.security} uuid not null,
  ${d.device_name} text,
  ${d.access} jsonb not null,
  ${d.challenge} uuid unique,
  ${d.challenge_expires_at} timestamptz,
  ${d.confirmed_at} timestamptz,
  ${d.expires_at} timestamptz not null
)`,
      ddl`create index ${device.index('mcp_device_user_idx')} on ${device} (${d.user_id})`,
      ddl`create index ${device.index('mcp_device_sid_idx')} on ${device} (${d.provider_id}, ${d.sid})`,
    ]
  },
}

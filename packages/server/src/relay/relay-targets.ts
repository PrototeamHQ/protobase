import type { ResourceModel } from '@protobase/schema'
import type { ResolvedTable } from '../better-auth/names/resolve-names'
import type { StoreNames } from '../better-auth/store/store-names'
import type { ModuleInput } from '../schema-modules/schema-module'
import { organizationMembersOf } from './organization-members'
import type { MemberTable } from './organization-members-sql'
import type { AccessTokenTables } from './access-tokens-sql'
import { listedTable } from './realtime-members-sql'
import { relayModels } from './relay-models'
import type { RealtimeRelaySettings } from './relay-options'

// The member table the organization trigger stands on, and the columns it reads.
const memberInput = (table: ResolvedTable) => {
  const input: MemberTable = { table: String(table), organization: table.columns.organization_id!.name, user: table.columns.user_id!.name }
  return { table: { ...(table.schema !== undefined && { schema: table.schema }), name: table.name }, input }
}

// The personal access token table the ended trigger stands on, with the user table the ban trigger stands on, and
// their columns.
const accessTokenInput = (store: StoreNames) => {
  const tokens = store.names.table('personal_access_token')
  const users = store.names.table('user')
  const input: AccessTokenTables = { tokens: String(tokens), user: tokens.columns.user_id!.name, expiresAt: tokens.columns.expires_at!.name, users: String(users), banned: users.columns.banned!.name }
  return { table: { ...(tokens.schema !== undefined && { schema: tokens.schema }), name: tokens.name }, input }
}

/**
 * What the relay module takes from the app for its channels (`appRelayChannels`): the sessions table of the auth store
 * `store` names and its end column, as SQL names them, each channel resource whose records list their members, by its table, and the store's
 * member table under `member` when a channel's records reach their whole organization, and with personal access tokens
 * their table under `token` of `access_tokens`. Refuses an app without its own sign-in, whose sessions the relay's
 * tickets name and end, organization-wide channels without organizations, and channels `relayModels` refuses with
 * `notices` as the app sets them.
 */
export const relayInput = (channels: RealtimeRelaySettings['channels'], models: readonly ResourceModel[], store: StoreNames | undefined, notices?: boolean): ModuleInput => {
  if (!store) throw new Error("relay needs the app's own sign-in (auth), whose sessions its tickets name and end")
  const relay = relayModels({ channels, notices }, models)
  const listed = [...relay.channels.values()].flatMap((channel) => (channel.listed ? [channel.listed] : []))
  const members = Object.fromEntries(
    listed.map((one) => {
      const { table } = one.model
      return [one.model.name, { table: { ...(table.schema !== undefined && { schema: table.schema }), name: table.name }, input: listedTable(one) }]
    }),
  )
  const organization = organizationMembersOf(relay, store.names) && { organization: { member: memberInput(store.names.table('member')) } }
  const session = store.names.table('session')
  const accessTokens = store.names.modules.includes('personal_access_tokens') && { access_tokens: { token: accessTokenInput(store) } }
  return { names: { sessions: String(session), session_expires_at: String(session.columns.expires_at) }, resources: { members, ...organization, ...accessTokens } }
}

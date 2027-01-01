import type { ResourceModel } from '@protobase/schema'
import { tableId } from '../better-auth/names/identifiers'
import type { ResolvedTable } from '../better-auth/names/resolve-names'
import type { StoreNames } from '../better-auth/store/store-names'
import type { ModuleInput } from '../schema-modules/schema-module'
import { keptNamesOf } from '../better-auth/organizations/kept-organizations'
import { needsPeople, peopleFeature } from '../better-auth/organizations/people-options'
import type { AppPeopleTables } from './app-people-sql'
import { memberRevocationsInput } from './member-revocations-sql'
import { hasMembers } from './relay-models'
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

const appPeopleInput = (store: StoreNames) => {
  const users = store.names.table('user')
  const sessions = store.names.table('session')
  const kept = store.pinnedId === undefined ? undefined : keptNamesOf(store.names)
  const member = kept?.table('member')
  const keys = store.users.keyTable && tableId(store.users.keyTable.schema, store.users.keyTable.table)
  if (keys && store.names.schema === undefined) throw new Error('The people relay needs auth.schema when the users are a view')
  const target = keys ?? users
  const sources = keys
    ? store.users.accessChanges?.map(({ schema, table, columns }) => ({ table: tableId(schema, table), columns }))
    : [{ table: users, columns: [users.columns.role.name, users.columns.banned.name, users.columns.ban_expires.name] }]
  if (!sources?.length || sources.some(({ columns }) => columns.length === 0)) {
    throw new Error('The people relay needs auth.users.accessChanges for a user view. Name the tables and columns that supply its roles and bans.')
  }
  const input: AppPeopleTables = {
    accounts: String(target),
    sources: sources.map(({ table, columns }) => ({ table: String(table), columns })),
    sessions: { table: String(sessions), user: sessions.columns.user_id.name },
    ...(store.peopleRoles && { roles: [...store.peopleRoles].sort() }),
    ...(keys && { external: true }),
    ...(kept && member && store.pinnedId !== undefined && { pin: {
      id: store.pinnedId,
      members: String(member),
      organization: member.columns.organization_id.name,
      user: member.columns.user_id.name,
    } }),
  }
  const first = sources[0]!.table
  return { table: { ...(first.schema !== undefined && { schema: first.schema }), name: first.name }, input }
}

/**
 * What the relay module takes from the app for its channels (`appRelayChannels`): the sessions table of the auth store
 * `store` names and its end column, as SQL names them, each channel resource whose records list their members, by its table, and the store's
 * member table under `member` when a channel's records reach their whole organization, and with personal access tokens
 * their table under `token` of `access_tokens`. Refuses an app without its own sign-in, whose sessions the relay's
 * tickets name and end, and channels `relayModels` refuses with `notices` as the app sets them.
 */
export const relayInput = (channels: RealtimeRelaySettings['channels'], models: readonly ResourceModel[], store: StoreNames | undefined, notices?: boolean, presence = false): ModuleInput => {
  if (!store) throw new Error("relay needs the app's own sign-in (auth), whose sessions its tickets name and end")
  const organizations = store.names.modules.includes('organizations')
  const appAudience = !organizations && Boolean(store.peopleRoles || store.pinnedId)
  const feature = peopleFeature([], channels, false, false)
  if (feature && !organizations && !appAudience) throw needsPeople(feature)
  const relay = relayModels({ channels, notices }, models, appAudience)
  const listed = [...relay.channels.values()].flatMap((channel) => (channel.listed ? [channel.listed] : []))
  const members = Object.fromEntries(
    listed.map((one) => {
      const { table } = one.model
      return [one.model.name, { table: { ...(table.schema !== undefined && { schema: table.schema }), name: table.name }, input: listedTable(one) }]
    }),
  )
  const organization = organizations && organizationMembersOf(relay, store.names) && { organization: { member: memberInput(store.names.table('member')) } }
  const session = store.names.table('session')
  const people = appAudience && (presence || [...relay.channels.values()].some(hasMembers)) && { app_people: { users: appPeopleInput(store) } }
  const accessTokens = store.names.modules.includes('personal_access_tokens') && { access_tokens: { token: accessTokenInput(store) } }
  const revisions = store.names.table('token_revision')
  const names = { sessions: String(session), session_expires_at: String(session.columns.expires_at), revisions: String(revisions), revision: String(revisions.columns.rev) }
  return { names, resources: { members, ...organization, ...accessTokens, ...people, ...memberRevocationsInput(relay, models, store) } }
}

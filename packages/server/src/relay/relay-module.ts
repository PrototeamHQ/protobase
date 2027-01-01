import { qualified } from '../notifications/schema-sql'
import type { ResourceReplaceable, SchemaModule } from '../schema-modules/schema-module'
import { accessTokensSql, accessTokensVersion, dropAccessTokensSql, type AccessTokenTables } from './access-tokens-sql'
import { dropMemberTableSql, memberTableSql, organizationMembersVersion, type MemberTable } from './organization-members-sql'
import { appPeopleSql, appPeopleVersion, dropAppPeopleSql, type AppPeopleTables } from './app-people-sql'
import { liveMembers } from './member-revocations-sql'
import { readRelay } from './read-relay'
import { dropListedSql, listedTableSql, membersFunctionsSql, membersTableSql, membersVersion, type ListedTable } from './realtime-members-sql'
import { sessionsSql, sessionsVersion } from './sessions-sql'

const statements = (list: readonly string[]) => `${list.join(';\n\n')};`

/** The triggers that keep `realtime.members` from one channel resource's records that list their members. */
const members: ResourceReplaceable = {
  name: 'members',
  title: 'The triggers that keep realtime.members',
  version: 1,
  compatibleFrom: 1,
  sql: (_names, input) => statements(listedTableSql(input as ListedTable)),
  drop: (_names, table) => statements(dropListedSql(qualified({ schema: table.schema, table: table.name }))),
  keptWhileOthers: false,
}

/**
 * The trigger on the auth store's member table that moves people in and out of the channels that reach their whole
 * organization, written while a channel resource has such records, under the key `member`.
 */
const organization: ResourceReplaceable = {
  name: 'organization',
  title: "The triggers that follow who is in an organization for the relay's organization-wide channels",
  version: organizationMembersVersion,
  compatibleFrom: organizationMembersVersion,
  sql: (_names, input) => statements(memberTableSql(input as MemberTable)),
  drop: (_names, table) => statements(dropMemberTableSql(qualified({ schema: table.schema, table: table.name }))),
  keptWhileOthers: false,
}

/**
 * The triggers that end a personal access token's sockets and live tokens when it is deleted or its user banned,
 * written while personal access tokens are on, under the key `token`, on the token table.
 */
const accessTokens: ResourceReplaceable = {
  name: 'access_tokens',
  title: "The triggers that end a deleted or banned personal access token's sockets and live tokens",
  version: accessTokensVersion,
  compatibleFrom: accessTokensVersion,
  sql: (_names, input) => statements(accessTokensSql(input as AccessTokenTables)),
  drop: () => statements(dropAccessTokensSql()),
  keptWhileOthers: false,
}

const appPeople: ResourceReplaceable = {
  name: 'app_people',
  title: "The triggers that update relay access for the app's people",
  version: appPeopleVersion,
  compatibleFrom: appPeopleVersion,
  sql: (_names, input) => statements(appPeopleSql(input as AppPeopleTables)),
  drop: () => statements(dropAppPeopleSql()),
  keptWhileOthers: false,
}

/**
 * What the realtime relay needs of the app's database: the trigger that ends a deleted sign-in session's sockets and
 * live tokens, on the sessions table the auth store names (`names.sessions`, as SQL names it, with its end column
 * `names.session_expires_at`), which queues a job, so it is written
 * after the auth store's steps and the jobs schema; and `realtime.members` with the triggers that keep it from the
 * channel records that list their members, and with organization-wide channels the trigger that follows the auth
 * store's member table, and with personal access tokens the triggers that end theirs. Its table is never dropped.
 */
export const relayModule: SchemaModule = {
  label: 'the realtime relay',
  title: "The trigger that ends a deleted sign-in session's sockets and live tokens on the realtime relay, and realtime.members with the triggers that keep it from the channel records that list their members",
  steps: [
    { step: 1, name: 'members', title: 'The realtime.members table', additive: true, sql: () => statements(membersTableSql) },
    { step: 2, name: 'live_revision', title: "Each person's live access revision", additive: true, sql: (names) => `alter table ${names.revisions} add column live_rev bigint;` },
  ],
  replaceables: [
    // Version 2 only adds the revocations, which the code of version 1 does not read.
    { name: 'sessions', title: "The trigger that ends a deleted session's sockets and live tokens", version: sessionsVersion, compatibleFrom: 1, sql: (names) => statements(sessionsSql(names.sessions!, names.session_expires_at!)) },
    { name: 'members', title: 'The functions that keep realtime.members', version: membersVersion, compatibleFrom: membersVersion, sql: () => statements(membersFunctionsSql) },
  ],
  resourceReplaceables: [members, organization, accessTokens, appPeople, liveMembers],
  read: readRelay(members, organization, accessTokens, appPeople),
}

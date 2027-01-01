import type { AppSettingRequirement } from '@protobase/config'

const organizationsOn = { path: 'auth.organizations.enabled', value: true } as const

export const chatRequirements: readonly AppSettingRequirement[] = [
  { path: 'auth', reason: 'Chat needs signed-in participants.', example: {} },
  { path: 'auth.roles.participant', reason: 'Participants can read channels they belong to and post messages.', example: 'Participant' },
  { path: 'auth.roles.moderator', reason: 'Moderators can also remove messages from channels they can read.', example: { label: 'Moderator', grants: ['participant'] } },
  { path: 'auth.people', reason: 'The members picker and mentions need a people directory.', example: ['admin', 'participant', 'moderator'], unless: organizationsOn },
  { path: 'authenticate.tenant', reason: 'Channels and messages need a workspace ID.', example: 'main', unless: organizationsOn },
  {
    path: 'realtime.relay.channels.channels',
    reason: 'Live channel updates and typing are visible only to each channel’s audience.',
    value: { members: { field: 'member_ids', organization: 'when-null' }, mentions: 'mentions' },
  },
  {
    path: 'realtime.relay.channels.direct_messages',
    reason: 'Live direct messages and typing are visible only to their members.',
    value: { members: { field: 'member_ids' }, mentions: 'mentions' },
  },
  {
    path: 'supabaseApi',
    reason: 'The compatible API uses database policies instead of Chat’s record access rules.',
    value: false,
    when: { path: 'supabaseApi' },
  },
  {
    path: 'mcpEndpoint.sql',
    reason: 'The SQL tool reads outside Chat’s record access rules.',
    value: false,
    when: { path: 'mcpEndpoint.sql', value: true },
  },
  {
    path: 'assistant',
    reason: 'The built-in assistant’s SQL tools can read private channels and messages outside the record access rules and tenant scope.',
    value: false,
    unless: { path: 'assistant.url' },
  },
]

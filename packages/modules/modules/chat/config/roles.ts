import { defineRoles } from '@protobase/schema'

type ChatResource = 'attachments' | 'channels' | 'direct_messages' | 'messages' | 'reactions' | 'read_positions'

const participating = [
  'attachments.read', 'attachments.create',
  'channels.read', 'channels.create',
  'direct_messages.read', 'direct_messages.create',
  'messages.read', 'messages.create', 'messages.update',
  'reactions.read', 'reactions.create', 'reactions.delete',
  'read_positions.read', 'read_positions.create', 'read_positions.update',
] as const

const chatGrants = {
  participant: [...participating, 'messages.delete.own', 'attachments.delete.own'],
  moderator: [...participating, 'messages.delete', 'attachments.delete'],
} as const

/** The module's roles. The app owns the rest of its role policy. */
export const roles = defineRoles<ChatResource>(chatGrants)

/** The grants used by chat record rules, including the built-in superuser within chat. */
export const chatRoles = defineRoles<ChatResource>({
  ...chatGrants,
  admin: ['attachments.*', 'channels.*', 'direct_messages.*', 'messages.*', 'reactions.*', 'read_positions.*'],
})

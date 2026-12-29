import { defineRoles } from '@protobase/schema'

const participating = ['channels.read', 'channels.create', 'messages.read', 'messages.create', 'messages.update'] as const

const chatGrants = {
  participant: [...participating, 'messages.delete.own'],
  moderator: [...participating, 'messages.delete'],
} as const

/** The module's roles. The app owns the rest of its role policy. */
export const roles = defineRoles<'channels' | 'messages'>(chatGrants)

/** The grants used by chat record rules, including the built-in superuser within chat. */
export const chatRoles = defineRoles<'channels' | 'messages'>({ ...chatGrants, admin: ['channels.*', 'messages.*'] })

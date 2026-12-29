// Adapted for use as a Protobase app module.
import { l, view } from '@protobase/schema'
import { messagesConversation } from '../messages/conversation'
import type { channels } from './data'

/**
 * The organization's channels the reader may read, listed in the sidebar by name: a member opens one to chat in it, or
 * starts one with a name, an optional topic and whether it is private, with its members. A channel's page is its chat,
 * filling the area; the chat links to its standard page, read rather than a form, with its topic, who reads it, a private
 * channel's members and Edit for its name, topic and members. When someone types, the sidebar and conversation
 * show it live over the realtime relay.
 */
export const channelsView = view<typeof channels>('channels')
  .names({ singular: 'Channel', plural: 'Channels' })
  .nav({ recent: { orderBy: 'name asc', limit: 20, typing: true, unread: true }, start: { filter: 'is_default = true' } })
  .title((r) => r.name)
  .fields((r) => ({
    topic: r.topic.help('What the channel is for, shown under its name'),
    kind: r.kind.label('Who reads it').valueLabels({ public: 'Everyone in the organization', private: 'Its members only' }),
    member_ids: r.member_ids.label('Members').widget('members').help('Of a private channel: who reads it besides you', { when: 'editing' }),
  }))
  .list((r) => ({ columns: [r.name, r.topic, r.kind], sort: [[r.name, 'asc']] }))
  // A chat's channels are started in it, never moved in or out as files.
  .import(false)
  .export(false)
  .recordMode('read')
  .record({
    conversation: {
      ...messagesConversation,
      field: 'channel_id',
      subtitle: 'topic',
      readPosition: { resource: 'read_positions', field: 'channel_id', message: 'last_read_id' },
      placeholder: 'Message #{{name}}',
      empty: 'This is the start of #{{name}}.',
    },
  })
  .layout((r) => [l.section('Channel', [r.topic, r.kind]), l.section('Members', [r.member_ids], { when: 'kind = "private"' })])

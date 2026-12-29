// Adapted for use as a Protobase app module.
import { l, view } from '@protobase/schema'
import type { messages } from './data'

/**
 * Messages are read and written on their conversation's page. Search finds messages by their words within the
 * conversations the reader can see and opens the result in its conversation or thread.
 */
export const messagesView = view<typeof messages>('messages')
  .names({ singular: 'Message', plural: 'Messages' })
  .help('Messages and thread replies in channels and direct messages you can read.')
  .title((r) => r.body)
  .fields((r) => ({
    body: r.body.label('Message'),
    channel_id: r.channel_id.label('Channel'),
    direct_message_id: r.direct_message_id.label('Direct message'),
    thread_id: r.thread_id.label('Thread starter').help('ID of the first message in the thread. Empty for a top-level message.'),
    author_id: r.author_id.label('Author user ID'),
    mentions: r.mentions.label('Mentioned user IDs').help('User IDs of the people tagged in the message.'),
    reader_id: r.reader_id.label('Your user ID').help('The signed-in reader’s user ID. Use it to filter personal mentions.'),
    sent_at: r.sent_at.label('Sent'),
  }))
  .list((r) => ({ columns: [r.body, r.channel_id, r.direct_message_id, r.sent_at], sort: [[r.id, 'desc']], search: [r.body] }))
  // Messages are written in their conversation, never moved in or out as files.
  .import(false)
  .export(false)
  .recordMode('read')
  .recordOpens([
    { kind: 'record', resource: 'channels', key: '{{channel_id}}', thread: '{{thread_id}}' },
    { kind: 'record', resource: 'channels', key: '{{channel_id}}' },
    { kind: 'record', resource: 'direct_messages', key: '{{direct_message_id}}', thread: '{{thread_id}}' },
    { kind: 'record', resource: 'direct_messages', key: '{{direct_message_id}}' },
  ])
  // Its page says what was written where and when, not the fields the chat keeps for itself, such as its mentions.
  // A thread's first message lists its replies, oldest first, as its thread reads.
  .layout((r) => [
    l.section('Message', [r.body, r.channel_id, r.direct_message_id, r.sent_at, r.thread_id]),
    l.related('Replies', { resource: 'messages', field: 'thread_id', sort: 'id asc', columns: ['body', 'sent_at'] }),
  ])
  // The standard page, which the record opens in place of only when its conversation is out of reach, links to it.
  .actions((a) => [
    a.link('open_channel', { label: 'Open channel', when: 'channel_id:*', to: { kind: 'record', resource: 'channels', key: '{{channel_id}}' } }),
    a.link('open_direct_message', { label: 'Open direct message', when: 'direct_message_id:*', to: { kind: 'record', resource: 'direct_messages', key: '{{direct_message_id}}' } }),
  ])

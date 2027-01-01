// Adapted for use as a Protobase app module.
import { f, resource, where, type AccessContext } from '@protobase/schema'
import { chatRoles } from '../roles'

/** The most people one message mentions, as the comments' mentions allow. */
export const maxMentions = 20

/** Whether a message's mentions are what the composer gives: an array of at most `maxMentions` user ids. */
export const mentionIds = (mentions: unknown) =>
  Array.isArray(mentions) && mentions.length <= maxMentions && mentions.every((id) => typeof id === 'string' && id.length > 0)

/** The row filter of the signed-in person's own messages. */
const mine = (ctx: AccessContext) => where.eq('author_id', ctx.user!.id!)

/**
 * A message in a channel or direct message or, with `thread_id`, a reply in one of its threads. Only people who can read
 * the conversation can read or post messages. Only the author edits a message. The author and moderators can delete it
 * while it has no replies.
 */
export const messages = resource('messages')
  .table('messages')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    channel_id: f.relation('channels').optional().filterable().access({ update: () => false }),
    direct_message_id: f.relation('direct_messages').optional().filterable().access({ update: () => false }),
    // For a reply, its thread's first message, a message of the same conversation's flow, which the database checks;
    // null for a message of the flow.
    thread_id: f.relation('messages').optional().filterable().access({ update: () => false }),
    author_id: f.text().readOnly().filterable(),
    // Null on a message made entirely of files.
    body: f.text().min(1).max(10_000).optional(),
    // The user ids of the people the message mentions, as the composer gives them: a JSON array, `[]` for none, as a
    // message from the create form, which has no input for them, has.
    mentions: f.json().default([]).filterable(),
    sent_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
    // When its author last changed its body or mentions, set by the database; null for a message never edited.
    edited_at: f.timestamp().readOnly().optional(),
    // How many replies its thread has and when the last came, kept by the database; 0 and null for none.
    reply_count: f.integer().readOnly(),
    last_reply_at: f.timestamp().readOnly().optional(),
  })
  .reader('reader_id', { field: f.text(), reads: (r) => [r.id], compute: (rows, { caller }) => rows.map(() => caller.id) })
  .primaryKey((r) => r.id)
  // Search finds a message by the words of its body, in the conversations its reader may read.
  .search((r) => [r.body])
  .tenant((r) => r.organization_id)
  .author((r) => r.author_id)
  // Whose a message is, for `messages.delete.own`: a participant deletes their own, a moderator any they read.
  .owner((r) => r.author_id)
  .parent((r) => r.channel_id, 'read')
  .parent((r) => r.direct_message_id, 'read')
  .validate((message) => ((message.channel_id == null) === (message.direct_message_id == null) ? [{ field: 'channel_id', message: 'Post a message into a channel or a direct message, one of them' }] : undefined))
  .validate((message) => (mentionIds(message.mentions) ? undefined : [{ field: 'mentions', message: `Mention at most ${maxMentions} people, by their user ids` }]))
  .access({
    read: chatRoles.can('messages.read'),
    create: chatRoles.can('messages.create'),
    update: chatRoles.can('messages.update').and(mine),
    delete: chatRoles.can('messages.delete'),
  })
  .live()

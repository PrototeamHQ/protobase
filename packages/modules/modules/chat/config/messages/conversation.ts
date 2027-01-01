// Adapted for use as a Protobase app module.
import { emojiLabels } from '../reactions/labels'

/**
 * The conversation's messages, under each author's name and time, with edits, mentions, thread replies and typing.
 * A thread's first message stays while it has replies.
 */
export const messagesConversation = {
  resource: 'messages',
  sender: 'author_id',
  time: 'sent_at',
  text: 'body',
  edited: 'edited_at',
  mentions: 'mentions',
  edit: true,
  delete: { unless: 'reply_count > 0' },
  reactions: { resource: 'reactions', field: 'message_id', user: 'user_id', emoji: 'emoji', labels: emojiLabels },
  thread: { field: 'thread_id', count: 'reply_count', last: 'last_reply_at' },
  attachments: { resource: 'attachments', field: 'message_id', file: 'file', width: 'width', height: 'height' },
  typing: true,
} as const

// Adapted for use as a Protobase app module.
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
  thread: { field: 'thread_id', count: 'reply_count', last: 'last_reply_at' },
  typing: true,
} as const

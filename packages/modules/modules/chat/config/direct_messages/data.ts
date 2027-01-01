// Adapted for use as a Protobase app module.
import { f, FieldIssue, resource } from '@protobase/schema'
import { holdsMe, maxMembers, memberIds } from '../conversations/members'
import { chatRoles } from '../roles'

/**
 * public.direct_messages: a conversation between two or more people of an organization, which only they read. Its starter
 * picks the others and the database adds the starter. One set of people has one: Unique (organization_id, member_key),
 * and starting it again opens that one for its members.
 */
export const directMessages = resource('direct_messages')
  .table('direct_messages')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    // The people in it, as user ids.
    member_ids: f.json(),
    // The sorted members the database generates for the unique key; the app reads member_ids instead.
    member_key: f.json().readOnly(),
    author_id: f.text().readOnly(),
    created_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .author((r) => r.author_id)
  .openExisting((r) => [r.organization_id, r.member_key])
  .validate((conversation) => (memberIds(conversation.member_ids) ? undefined : [{ field: 'member_ids', message: `Pick at most ${maxMembers} people, by their user ids` }]))
  .prepare((values, { user }) => {
    const members = values.member_ids
    if (!Array.isArray(members)) return values
    // Validate the full list the database will store, including the creator.
    const creator = String(user.id)
    if (!members.some((id) => id !== creator)) throw new FieldIssue('member_ids', 'Pick at least one other person')
    return members.includes(creator) ? values : { ...values, member_ids: [...members, creator] }
  })
  // Its members alone read it, the superuser too. Nobody changes or deletes one: its people are who it is between.
  .access({
    read: chatRoles.can('direct_messages.read').and(holdsMe),
    create: chatRoles.can('direct_messages.create'),
    update: () => false,
    delete: () => false,
  })
  .live()

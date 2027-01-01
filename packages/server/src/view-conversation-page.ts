import { messageFieldsProblems, messageTextProblems } from '@protobase/layout'
import type { ConversationPageModel, ReadPositionModel, ResourceModel } from '@protobase/schema'
import { textPlaceholders } from '@protobase/schema/internal'
import { attachmentsErrors, pruneAttachments } from './view-conversation-attachments'
import { keyFieldErrors, ownerErrors, sensitiveErrors, typeErrors } from './view-conversation'
import { cardsErrors, pruneCards } from './view-conversation-cards'
import { deleteErrors, readsDeleteCondition } from './view-conversation-delete'
import { mentionGroupsErrors } from './view-conversation-mention-groups'
import { notificationsErrors, readsNotifications } from './view-conversation-notifications'
import { reactionsErrors, readsReactions } from './view-conversation-reactions'
import { readsThreads, threadErrors } from './view-conversation-thread'
import { matchErrors } from './view-related'
import { pruneRecordToolCalls, toolCallsErrors } from './view-tool-calls'
import { readable, typedErrors } from './view-typed-field'

const datedTypes = ['date', 'timestamp']

// The box's hint and the empty conversation's text fill their `{{field}}`s from the record, so each names a field it has
const recordTextErrors = (prop: string, text: string | undefined, record: ResourceModel) =>
  textPlaceholders(text ?? '').filter((name) => !Object.hasOwn(record.fields, name)).map((name) => `${prop}: names field "${name}", which ${record.name} does not have`)

// The reader finds their own position by its author, which the server sets, so it is filterable rather than sendable
const authorErrors = (model: ResourceModel) => {
  if (model.author === undefined) return [`${model.name} has no .author(), so it cannot keep each reader's own position`]
  return model.fields[model.author]?.filterable ? [] : [`"${model.author}" on ${model.name} is not filterable, so a reader's own position cannot be found`]
}

// The reader's first read creates their position with these fields and later reads move it, so the page sends them
const sentErrors = (model: ResourceModel, prop: string, name: string, checked: string[]) => {
  if (checked.length > 0) return checked
  return model.fields[name]!.readOnly || name === model.tenant || name === model.author ? [`${prop}: "${name}" is read-only on ${model.name}`] : []
}

// The reader's own position: a record per reader, by its author, pointing at the record, holding a message's integer key
const readPositionErrors = (position: ReadPositionModel, resource: string, messages: ResourceModel, models: Record<string, ResourceModel>) => {
  const model = models[position.resource]
  if (!model) return [`unknown resource "${position.resource}"`]
  const keyField = messages.primaryKey.length === 1 ? messages.fields[messages.primaryKey[0]!] : undefined
  return [
    ...authorErrors(model),
    ...sentErrors(model, 'field', position.field, matchErrors(model, position.field, resource).map((error) => `field: ${error}`)),
    ...sentErrors(model, 'message', position.message, typedErrors(model, 'message', position.message, ['integer'], "it holds a message's key, an integer")),
    ...(keyField?.type === 'integer' ? [] : [`${messages.name} needs a key of one integer column, which grows as messages arrive`]),
  ]
}

// The fields every message needs, and whether the page's resource can own them
const coreErrors = (page: ConversationPageModel, resource: string, models: Record<string, ResourceModel>) => {
  const owner = ownerErrors(page, resource, models)
  if (owner.length > 0) return owner
  const target = models[page.resource]!
  const fields = messageFieldsProblems(page, target)
  return [...matchErrors(target, page.field, resource).map((error) => `field: ${error}`), ...fields, ...(fields.length === 0 ? [...typeErrors(page, target), ...sensitiveErrors(page, target)] : [])]
}

/**
 * What is wrong with a record page that is the record's conversation (`.record({ conversation })`) on the view of
 * `resource`, against the full models; empty when it can be shown. The record's own fields are checked by the view.
 */
export const conversationPageErrors = (page: ConversationPageModel, resource: string, models: Record<string, ResourceModel>): string[] => {
  const core = coreErrors(page, resource, models)
  if (core.length > 0) return core
  const target = models[page.resource]!
  const record = models[resource]!
  return [
    ...keyFieldErrors(target, page.field, resource).map((error) => `field: ${error}`),
    ...messageTextProblems(page.text, target).map((error) => `text: ${error}`),
    ...typedErrors(target, 'edited', page.edited, datedTypes, 'a message is marked edited by a date or timestamp field'),
    ...typedErrors(target, 'mentions', page.mentions, ['json'], 'mentions are a JSON field of user ids'),
    ...typedErrors(record, 'subtitle', page.subtitle, ['text'], 'a subtitle is a text field'),
    ...typedErrors(record, 'members', page.members, ['json'], 'members are a JSON field of user ids'),
    ...recordTextErrors('placeholder', page.placeholder, record),
    ...recordTextErrors('empty', page.empty, record),
    ...(page.mentionGroups ? mentionGroupsErrors(page.mentionGroups, target, page.mentions).map((error) => `mentionGroups: ${error}`) : []),
    ...(page.readPosition ? readPositionErrors(page.readPosition, resource, target, models).map((error) => `readPosition: ${error}`) : []),
    ...(page.notifications ? notificationsErrors(page.notifications, resource, models).map((error) => `notifications: ${error}`) : []),
    ...(page.reactions ? reactionsErrors(page.reactions, page.resource, models).map((error) => `reactions: ${error}`) : []),
    ...(page.attachments ? attachmentsErrors(page.attachments, page.resource, models).map((error) => `attachments: ${error}`) : []),
    ...(page.calls ? toolCallsErrors(page.calls, resource, models).map((error) => `calls: ${error}`) : []),
    ...(page.cards ? cardsErrors(page.cards, page.resource, models).map((error) => `cards: ${error}`) : []),
    ...(page.thread ? threadErrors(page.thread, target).map((error) => `thread: ${error}`) : []),
    ...deleteErrors(page.delete, target).map((error) => `delete: ${error}`),
  ]
}

/**
 * The conversation page as a caller may see it: gone, so the standard page shows, when they cannot read the messages
 * or a field each one needs; without its edited mark, mentions, mention groups, subtitle or members when they cannot
 * read those fields, without its read position or notification setting when they cannot read that resource, the fields
 * it names or its author, and without its
 * reactions, attachments, tool calls or cards when they cannot read what each of those needs. With threads, it is gone too when they cannot read the
 * threads' fields, as the conversation would then show the replies in threads among its own messages. Delete is left
 * out for one who cannot read the fields its condition reads, so they never get a Delete the condition would forbid.
 */
export const pruneConversationPage = (page: ConversationPageModel, resource: string, models: Record<string, ResourceModel>): ConversationPageModel | undefined => {
  const { edited, mentions, mentionGroups, subtitle, members, readPosition, notifications, reactions, attachments, calls, cards, thread, delete: deletes, ...core } = page
  if (coreErrors(page, resource, models).length > 0) return
  const target = models[page.resource]
  if (thread && !readsThreads(thread, target)) return
  const record = models[resource]
  const position = readPosition && models[readPosition.resource]
  const attachmentsShown = attachments && pruneAttachments(attachments, models)
  const callsShown = calls && pruneRecordToolCalls(calls, resource, models)
  const cardsShown = cards && pruneCards(cards, models)
  const keepsPosition = readPosition !== undefined && position !== undefined && [readPosition.field, readPosition.message, position.author].every((name) => readable(position, name))
  return {
    ...core,
    ...(readable(target, edited) && { edited }),
    ...(readable(target, mentions) && { mentions }),
    ...(mentionGroups && readable(target, mentionGroups.field) && { mentionGroups }),
    ...(readable(record, subtitle) && { subtitle }),
    ...(readable(record, members) && { members }),
    ...(keepsPosition && { readPosition }),
    ...(notifications && readsNotifications(notifications, models) && { notifications }),
    ...(reactions && readsReactions(reactions, models) && { reactions }),
    ...(thread && { thread }),
    ...(attachmentsShown && { attachments: attachmentsShown }),
    ...(callsShown && { calls: callsShown }),
    ...(cardsShown && { cards: cardsShown }),
    ...(deletes !== undefined && deletes !== false && readsDeleteCondition(deletes, target) && { delete: deletes }),
  }
}

import type { MentionGroupsModel, ResourceModel } from '@protobase/schema'
import { typedErrors } from './view-typed-field'

// A key is written as `@key` and read back as a word of its own, so it holds only what a word does
const keyPattern = /^[\p{L}\p{N}_-]+$/u

const groupErrors = (groups: MentionGroupsModel['groups']) => {
  if (groups.length === 0) return ['groups: names no group']
  const keys = groups.map((group) => group.key)
  return [
    ...keys.filter((key) => !keyPattern.test(key)).map((key) => `groups: "${key}" is no key of letters, digits, _ and -`),
    ...keys.filter((key, index) => keys.indexOf(key) !== index).map((key) => `groups: "${key}" is named twice`),
    ...groups.filter((group) => group.label.trim() === '').map((group) => `groups: "${group.key}" has no label`),
  ]
}

/**
 * What is wrong with a conversation's `mentionGroups` on its message resource `messages`: a JSON field each message
 * sent may set, other than the page's `mentions`, and groups with keys of their own and labels; empty when it can be
 * shown.
 */
export const mentionGroupsErrors = (option: MentionGroupsModel, messages: ResourceModel, mentions: string | undefined) => {
  const typed = typedErrors(messages, 'field', option.field, ['json'], 'it holds the keys of the groups a message mentions, a JSON field')
  const field = typed.length === 0 ? messages.fields[option.field]! : undefined
  // A message writes the people it mentions and the groups each to its own field, so one would overwrite the other
  const shared = option.field === mentions ? [`field: "${option.field}" is also mentions, which keeps the people a message mentions`] : []
  return [...typed, ...(field?.readOnly ? [`field: "${option.field}" is read-only on ${messages.name}`] : []), ...shared, ...groupErrors(option.groups)]
}

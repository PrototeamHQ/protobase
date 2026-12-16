import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { mentionGroupsErrors } from './view-conversation-mention-groups'

const messages = resource('messages')
  .table('messages')
  .fields({ id: f.integer().readOnly(), body: f.text(), groups: f.json().optional(), stamped: f.json().readOnly() })
  .primaryKey((r) => r.id)
  .toModel()

const option = { field: 'groups', groups: [{ key: 'channel', label: 'Notify everyone in the conversation' }, { key: 'here', label: 'Notify everyone online' }] }

describe('mentionGroupsErrors', () => {
  it('takes groups kept in a JSON field each message sent sets', () => {
    expect(mentionGroupsErrors(option, messages, 'mentions')).toEqual([])
  })

  it('names a field that is no JSON or that a message cannot set', () => {
    expect(mentionGroupsErrors({ ...option, field: 'body' }, messages, 'mentions')).toEqual(['field: "body" is text; it holds the keys of the groups a message mentions, a JSON field'])
    expect(mentionGroupsErrors({ ...option, field: 'stamped' }, messages, 'mentions')).toEqual(['field: "stamped" is read-only on messages'])
    expect(mentionGroupsErrors({ ...option, field: 'nope' }, messages, 'mentions')).toEqual(['field: unknown field "nope" on messages'])
  })

  it('names a field the people a message mentions are kept in too', () => {
    expect(mentionGroupsErrors(option, messages, 'groups')).toEqual(['field: "groups" is also mentions, which keeps the people a message mentions'])
  })

  it('needs groups with keys of a word each, named once, and labels', () => {
    expect(mentionGroupsErrors({ ...option, groups: [] }, messages, 'mentions')).toEqual(['groups: names no group'])
    expect(mentionGroupsErrors({ ...option, groups: [{ key: 'every one', label: 'All' }, { key: 'here', label: ' ' }, { key: 'here', label: 'Online' }] }, messages, 'mentions')).toEqual([
      'groups: "every one" is no key of letters, digits, _ and -',
      'groups: "here" is named twice',
      'groups: "here" has no label',
    ])
  })
})

import { mentionPattern, type PickedUser } from './mention-text'

/** A named group a message mentions as `@key`, such as `@here`, and what the list says it reaches. */
export type MentionGroup = { key: string; label: string }

/** What `@` lists: a group, or a person to pick. */
export type MentionOption = { kind: 'group'; group: MentionGroup } | { kind: 'person'; user: PickedUser }

/** The groups whose key starts with `query`, ignoring case, in their order: listed above the people. */
export const matchingGroups = (groups: readonly MentionGroup[], query: string) => {
  const wanted = query.toLocaleLowerCase()
  return groups.filter((group) => group.key.toLocaleLowerCase().startsWith(wanted))
}

/** The options `@` lists for `query`: the matching groups first, then the people found. */
export const mentionOptions = (groups: readonly MentionGroup[], query: string, people: readonly PickedUser[]): MentionOption[] => [
  ...matchingGroups(groups, query).map((group) => ({ kind: 'group' as const, group })),
  ...people.map((user) => ({ kind: 'person' as const, user })),
]

/**
 * The keys of the groups whose `@key` is written in the text as a word of its own, each once, in the groups' order. A
 * key may hold `-`, so `@here-team` is not `@here`.
 */
export const mentionedGroups = (text: string, groups: readonly MentionGroup[]) => {
  const pattern = mentionPattern(groups.map((group) => group.key), '\\-')
  const written = new Set(pattern ? [...text.matchAll(pattern)].map((match) => match[1]!) : [])
  return groups.filter((group) => written.has(group.key)).map((group) => group.key)
}

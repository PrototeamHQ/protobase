import { checkFilter, checkOrderBy, parseFilter, parseOrderBy } from './filter'
import { relatedErrors, splitRelated } from './filter/related'
import type { NavMarksModel, NavRecentModel, ResourceModel, StatusTone } from './model'

export const statusTones = ['neutral', 'info', 'success', 'warning', 'danger'] as const satisfies readonly StatusTone[]

/** How many records a sidebar group shows when `limit` is not set. */
export const defaultRecentLimit = 3

const maxLimit = 20

/** What is wrong with a sidebar list's filter, which is read as a list filter the server fills `@user.<name>` into. */
export const filterErrors = (model: ResourceModel, source: string) => {
  const parsed = parseFilter(source)
  if (!parsed.ok) return parsed.errors
  if (!parsed.ast) return []
  const checked = checkFilter(model, parsed.ast, { reader: 'sample' })
  return checked.ok ? [] : checked.errors
}

/**
 * What is wrong with a list's own filter, as `filterErrors` has it, but one that may hold `related()` terms, as a list
 * read's does. What those name is for the server to check, which knows the other resources (`sampledReadFilterErrors`).
 */
export const listFilterErrors = (model: ResourceModel, source: string) => {
  const parsed = parseFilter(source)
  if (!parsed.ok) return parsed.errors
  if (!parsed.ast) return []
  const misplaced = relatedErrors(parsed.ast)
  if (misplaced.length > 0) return misplaced
  const { rest } = splitRelated(parsed.ast)
  const checked = rest && checkFilter(model, rest, { reader: 'sample' })
  return checked && !checked.ok ? checked.errors : []
}

export const orderByErrors = (model: ResourceModel, source: string) => {
  const parsed = parseOrderBy(source)
  if (!parsed.ok) return parsed.errors
  const checked = checkOrderBy(model, parsed.items)
  return checked.ok ? [] : checked.errors
}

// The field types each of a mark's parts reads
const markTypes: Record<keyof NavMarksModel, readonly string[]> = {
  strong: ['boolean'],
  count: ['integer', 'bigint', 'decimal'],
  label: ['text', 'enum'],
  person: ['text', 'uuid', 'integer', 'bigint'],
}

/** The fields a sidebar group's marks read. */
export const navMarkFields = (marks: NavRecentModel['marks']) => Object.values(marks ?? {}).filter((name) => name !== undefined)

const marksErrors = (marks: NavRecentModel['marks'], model: ResourceModel): string[] => {
  if (marks === undefined) return []
  // A config written as JSON may still give the name of a hook the browser ran
  if (typeof marks !== 'object') return ['marks names the fields a mark reads, such as { strong: \'is_favorite\' }']
  const parts = Object.entries(marks).filter(([, name]) => name !== undefined) as Array<[keyof NavMarksModel, string]>
  if (parts.length === 0) return ['marks names no field']
  return parts.flatMap(([part, name]) => {
    if (!Object.hasOwn(markTypes, part)) return [`marks has no part "${part}"; it takes ${Object.keys(markTypes).join(', ')}`]
    const field = Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined
    if (!field) return [`marks ${part} field "${name}" does not exist`]
    return markTypes[part].includes(field.type) ? [] : [`marks ${part} field "${name}" is a ${field.type} field, not ${markTypes[part].join(' or ')}`]
  })
}

/** What is wrong with a sidebar group's config for this model; empty when the group can be shown. */
export const navRecentErrors = (recent: NavRecentModel, model: ResourceModel): string[] => [
  ...(recent.status === undefined || Object.hasOwn(model.fields, recent.status) ? [] : [`status field "${recent.status}" does not exist`]),
  ...(recent.status === undefined && recent.pulse !== undefined ? ['pulse needs a status field'] : []),
  ...Object.entries(recent.tones ?? {})
    .filter(([, tone]) => !(statusTones as readonly string[]).includes(tone))
    .map(([value, tone]) => `tone "${tone}" for "${value}" is not one of ${statusTones.join(', ')}`),
  ...(recent.limit === undefined || (Number.isInteger(recent.limit) && recent.limit >= 1 && recent.limit <= maxLimit) ? [] : [`limit must be a whole number from 1 to ${maxLimit}`]),
  ...(recent.filter === undefined ? [] : listFilterErrors(model, recent.filter).map((error) => `filter: ${error.message}`)),
  ...(recent.orderBy === undefined ? [] : orderByErrors(model, recent.orderBy).map((error) => `orderBy: ${error.message}`)),
  ...marksErrors(recent.marks, model),
  ...(['typing', 'unread'] as const).flatMap((name) => (recent[name] === undefined || recent[name] === true ? [] : [`${name} is true or left out`])),
]

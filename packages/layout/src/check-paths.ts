import type { ResourceModel } from '@protobase/schema'
import { embeddedFilterFields, templatePlaceholders, wholePlaceholder } from '@protobase/schema/internal'
import { parseCondition } from './condition'
import { scopeComparisonProblems } from './condition-reader'
import { actionPathProblems, type ActionReads } from './check-action-paths'
import { equalitySlots } from './filter-slots'
import { intlProps } from './inline-fields'
import { defaultSource } from './list-blocks'
import type { LayoutChild, LayoutNode, LayoutValue } from './node'
import { resolveScopePath, type ScopeResolution } from './scope-lookup'
import { childScope, type Scope } from './walk'
import { shownProps } from './block-specs'

// The `{{path}}` placeholders in an element's props, checked against the records around it. Reads start in parallel
// at page load, so a read may take a value from the records around it only where it can be split per row:
// `field = {{path}}` as a top-level AND condition, which a `related()` subquery carries. Anything else would wait for
// the parent's rows.

export type PathCheckInput = {
  models: Record<string, ResourceModel>
  /** The page parameters the page's `SelectInput`s declare. */
  params: ReadonlySet<string>
  /** Those of them whose `SelectInput` gives choices, the only ones a read may take: any other value is the address's text. */
  chosen: ReadonlySet<string>
  /** What an `Action`'s own dialogs and calls give, where they are known; the names it reads of them go unchecked without. */
  reads?: ActionReads
}

export type PathFindings = { problems: string[]; warnings: string[] }

/** Props that shape a read, which are literals: a slot there would wait for the parent's rows. */
const shapeProps = ['resource', 'reference', 'target', 'source', 'sort', 'order', 'columns', 'perPage', 'limit', 'pagination', 'fields']

/** Props drawn as text, which read any path, as one text or as lines of `{ when, text }`. */
const displayProps = ['title', 'description', 'empty', 'label', 'emptyText', 'content', 'valueLabelTrue', 'valueLabelFalse', 'filename', 'masked', 'intro', 'ran', 'barLabel', 'runningText', 'openText']

/** The props of a dialog's blocks that take `{{…}}` slots, filled as they draw: a function read's query, an input's choices and default. */
const formProps = ['query', 'choices', 'defaultValue', 'value', 'help', 'suffix']

const formBlocks = new Set(['FunctionData', 'FileInput', 'Input', 'Select', 'Segmented', 'TypedConfirm', 'Checklist'])

const waits = 'this would wait for the parent\'s rows'

const isObject = (value: LayoutValue | undefined): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: LayoutValue | undefined): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings)
  return []
}

type Resolved = Extract<ScopeResolution, { ok: true }>

// A slot a read can take as it is, known from the address before any read: a page parameter or the page record's key.
const isAddressValue = (resolved: Resolved, models: PathCheckInput['models']) =>
  (resolved.kind === 'data' && resolved.variable === 'params') ||
  (resolved.kind === 'field' && resolved.context.at === 'root' && resolved.names.length === 1 && Boolean(models[resolved.context.resource]?.primaryKey.includes(resolved.names[0]!)))

/** Problems and warnings of the placeholders in an element's props, where it sits in `scope`. */
export const pathFindings = (node: LayoutNode, scope: Scope, { models, params, chosen, reads }: PathCheckInput): PathFindings => {
  const problems: string[] = []
  const warnings: string[] = []
  if (node.custom) return { problems, warnings }
  const resolve = (prop: string, path: string): Resolved | undefined => {
    const resolved = resolveScopePath(path, { models, scope, params, mode: 'stored' })
    if (!resolved.ok) {
      problems.push(`${prop}: ${resolved.message}`)
      return
    }
    if (resolved.kind === 'field' && resolved.shadows) warnings.push(`${prop}: ${resolved.shadows}`)
    return resolved
  }

  for (const prop of shapeProps) {
    if (strings(node.props[prop]).some((text) => templatePlaceholders(text).length > 0)) problems.push(`"${prop}" shapes the read and takes no {{…}}; ${waits}`)
  }
  // A slot inside a longer quoted value would be filled unescaped, so only one quoted alone is taken, as in a link's filter
  for (const prop of ['filter', 'edgeFilter', 'when', 'working', 'until']) {
    const value = node.props[prop]
    if (typeof value !== 'string') continue
    for (const path of embeddedFilterFields(value)) problems.push(`${prop}: "{{${path}}}" sits inside a longer quoted value; quote it alone, such as title = '{{${path}}}'`)
  }
  // What it draws as text: the props named here, and each its spec draws as text or lines; a Form's and a Dialog's own
  // button is read below, in the form it sends, and an Action's button and what it ran, which read its dialog and its
  // calls, by the Action
  const actionProps = node.type === 'Action' ? ['submit', 'ran'] : node.type === 'Form' || node.type === 'Dialog' ? ['submit'] : []
  const drawn = [...new Set([...displayProps, ...shownProps(node.type)])].filter((prop) => !actionProps.includes(prop))
  for (const prop of drawn) {
    const value = node.props[prop]
    if (typeof value === 'string') for (const path of templatePlaceholders(value)) resolve(prop, path)
  }
  for (const prop of intlProps) {
    for (const text of strings(node.props[prop])) for (const path of templatePlaceholders(text)) resolve(prop, path)
  }
  // A dialog's function read and inputs are filled where they draw, from any path, `@form` and `@data` included
  for (const prop of formProps) {
    if (!formBlocks.has(node.type)) continue
    for (const text of strings(node.props[prop])) for (const path of templatePlaceholders(text)) resolve(prop, path)
  }
  // A link's call on the side fills its body where it draws, from any path
  if (node.type === 'Link' && isObject(node.props.via)) for (const text of strings(node.props.via.body)) for (const path of templatePlaceholders(text)) resolve('via', path)
  // Conditions and lines that read the form's answers and its state where they draw: an input's disabled, its value's
  // and help's lines, and a form's or a dialog's button, its words and the condition that holds it, in the form it sends
  const inner = node.type === 'Form' || node.type === 'Dialog' ? childScope(node, scope) : scope
  const resolveIn = (prop: string, path: string) => {
    const resolved = resolveScopePath(path, { models, scope: inner, params, mode: 'stored' })
    if (!resolved.ok) problems.push(`${prop}: ${resolved.message}`)
  }
  // `checkedElsewhere` for the paths another check reads, such as a call's answer, which its flow knows
  const condition = (prop: string, when: string, checkedElsewhere: (path: string) => boolean = () => false) => {
    const parsed = parseCondition(when)
    if (!parsed.ok) return problems.push(`${prop}: not a valid condition: ${parsed.message}`)
    const compared = scopeComparisonProblems(parsed.ast, (name) => {
      const resolved = resolveScopePath(name, { models, scope: inner, params, mode: 'stored' })
      return resolved.ok && (resolved.kind === 'field' || resolved.kind === 'item')
    })
    for (const problem of compared.problems) problems.push(`${prop}: ${problem}`)
    for (const path of parsed.paths) if (!compared.named.has(path) && !checkedElsewhere(path)) resolveIn(prop, path)
  }
  // `texts` false where the prop's texts are checked with the input's other slots, above
  const lines = (prop: string, value: LayoutValue | undefined, texts = true) => {
    if (!Array.isArray(value)) return
    for (const [at, line] of value.entries()) {
      if (!isObject(line)) continue
      if (typeof line.when === 'string') condition(`${prop} ${at + 1}`, line.when)
      if (texts && typeof line.text === 'string') for (const path of templatePlaceholders(line.text)) resolveIn(`${prop} ${at + 1}`, path)
    }
  }
  // Text given as lines, each with the condition under which it shows
  for (const prop of drawn) lines(prop, node.props[prop])
  if (node.type === 'Action') problems.push(...actionPathProblems(node, { models, scope, params, ...(reads && { reads }) }))
  // The steps a ProgressSteps draws are a field of the record around it
  if (node.type === 'ProgressSteps' && typeof node.props.source === 'string') resolve('source', node.props.source)
  if ((node.type === 'Input' || node.type === 'ChoiceButton') && typeof node.props.disabled === 'string') condition('disabled', node.props.disabled)
  if (node.type === 'Answered' && typeof node.props.focus === 'string') condition('focus', node.props.focus)
  if (formBlocks.has(node.type)) {
    lines('value', node.props.value, false)
    lines('help', node.props.help, false)
  }
  // Conditions a form's blocks hold over its answers and the record around it: where a form goes once sent, when a file
  // is sent on, and when a connection counts as made
  if (node.type === 'Form' && typeof node.props.goWhen === 'string') condition('goWhen', node.props.goWhen)
  if (node.type === 'FileInput' && isObject(node.props.send) && typeof node.props.send.when === 'string') condition('send when', node.props.send.when)
  if (node.type === 'Connect' && typeof node.props.connected === 'string') condition('connected', node.props.connected)
  if (node.type === 'Form' || node.type === 'Dialog') {
    if (typeof node.props.submitDisabled === 'string') condition('submitDisabled', node.props.submitDisabled)
    if (node.type === 'Form' && isObject(node.props.leaveOut)) {
      for (const [key, when] of Object.entries(node.props.leaveOut)) {
        if (!isObject(node.props.body) || !Object.hasOwn(node.props.body, key)) problems.push(`leaveOut: "${key}" is no key of its body`)
        if (typeof when === 'string') condition(`leaveOut ${key}`, when)
      }
    }
    lines('submit', node.props.submit)
    if (typeof node.props.submit === 'string') for (const path of templatePlaceholders(node.props.submit)) resolveIn('submit', path)
  }
  // When a dialog's own button draws, and when it stays open on what its calls answered (`@data.<call>`, the flow's)
  if (node.type === 'Dialog') {
    if (typeof node.props.button === 'string') condition('button', node.props.button)
    if (typeof node.props.stays === 'string') condition('stays', node.props.stays, (path) => path.startsWith('@data.'))
  }
  // The answer a choice button gives is filled where it draws
  if (node.type === 'ChoiceButton' && typeof node.props.value === 'string') for (const path of templatePlaceholders(node.props.value)) resolveIn('value', path)
  // What a form sends is filled from its answers and what is around it: a Form's and a FunctionCall's body. An answer's
  // own part, such as an item's `@form.vms.name`, is the item's to have, so only the input it names is checked.
  if (node.type === 'Form' || node.type === 'FunctionCall') {
    for (const text of strings(node.props.body)) for (const path of templatePlaceholders(text)) resolveIn('body', path.startsWith('@form.') ? path.split('.').slice(0, 2).join('.') : path)
  }
  // A call's socket query is filled where it draws, from the records around it
  if (node.type === 'Call') for (const text of strings(node.props.query)) for (const path of templatePlaceholders(text)) resolve('query', path)
  // A copy button's text is filled where it draws, from any path, and so is a link's web address
  if (node.type === 'CopyButton' && typeof node.props.value === 'string') for (const path of templatePlaceholders(node.props.value)) resolve('value', path)
  if (node.type === 'Link' && typeof node.props.href === 'string') for (const path of templatePlaceholders(node.props.href)) resolve('href', path)
  if (node.type === 'ItemsInput' && typeof node.props.listKey === 'string') for (const path of templatePlaceholders(node.props.listKey)) resolve('listKey', path)
  // A log's function query is filled where it draws, from the records around it
  if (node.type === 'LogStream') for (const text of strings(node.props.query)) for (const path of templatePlaceholders(text)) resolve('query', path)

  // A slot in a read's data: an address value anywhere, a field of a record around it only as the one per-row split
  // of each read, a Graph's edges being a read of their own
  const perRow = new Map<string, number>()
  const dataSlot = (prop: string, path: string, splits: boolean) => {
    const resolved = resolve(prop, path)
    if (resolved?.kind === 'data' && resolved.variable === 'params' && !chosen.has(resolved.names[0]!)) {
      return problems.push(`${prop}: "{{${path}}}" comes from a SelectInput without choices, so any text in the address would reach the read; give it choices`)
    }
    if (!resolved || isAddressValue(resolved, models)) return
    if (resolved.kind !== 'field' || resolved.names.length > 1) return problems.push(`${prop}: "{{${path}}}" is no stored field of a record, so a read cannot take it`)
    if (!splits) return problems.push(`${prop}: "{{${path}}}" sits where a read cannot split it per row; only field = {{${path}}} as a top-level AND condition can, and ${waits}`)
    const read = prop === 'edgeFilter' ? 'edges' : 'own'
    perRow.set(read, (perRow.get(read) ?? 0) + 1)
    if (perRow.get(read)! > 1) problems.push(`${prop}: "{{${path}}}" is a second per-row condition, and a read splits by one; ${waits}`)
  }
  // A reference block's `source` is the implicit equality `target = {{source}}`, or `id in {{source}}`
  if (['RelatedList', 'LinkedRecords', 'LinkedRecord'].includes(node.type)) dataSlot('source', typeof node.props.source === 'string' ? node.props.source : defaultSource, true)
  const filter = node.props.filter
  for (const prop of ['filter', 'edgeFilter']) {
    const value = node.props[prop]
    if (typeof value !== 'string') continue
    // A filter that does not parse is reported by the filter check
    const found = equalitySlots(value)
    for (const slot of found?.slots ?? []) dataSlot(prop, slot.path, found!.split.has(slot))
  }
  // A whole `{{path}}` in a key, a filter object or a value is the equality `field = {{path}}` itself
  const wholes = (prop: string, values: string[]) => {
    for (const text of values) {
      const whole = wholePlaceholder(text)
      for (const path of templatePlaceholders(text)) dataSlot(prop, path, whole !== undefined)
    }
  }
  if (typeof filter === 'object' && filter !== null && !Array.isArray(filter)) wholes('filter', strings(filter))
  if (typeof node.props.recordKey === 'string') wholes('recordKey', [node.props.recordKey])
  // A <Trans>'s values are text it formats, and a form's or composer's values it sends with a write: either reads any path
  // A write's value from the address is the address's text unless a SelectInput gives its choices, as a read's filter is
  if (node.props.values !== undefined) {
    for (const text of strings(node.props.values)) {
      for (const path of templatePlaceholders(text)) {
        const resolved = resolve('values', path)
        if (node.type !== 'Trans' && resolved?.kind === 'data' && resolved.variable === 'params' && !chosen.has(resolved.names[0]!)) problems.push(`values: "{{${path}}}" comes from a SelectInput without choices, so any text in the address would reach the write; give it choices`)
      }
    }
  }
  return { problems, warnings }
}

/**
 * Problems and warnings of the placeholders in an element's text children, which draw where its children do, and in
 * the text of its fallback, which draws in its place, each checked as a prop's text is: a path no record around it
 * has fails, rather than drawing as empty. A custom component's text is checked as a block's.
 */
export const textChildFindings = (node: LayoutNode, scope: Scope, { models, params }: Pick<PathCheckInput, 'models' | 'params'>): PathFindings => {
  const problems: string[] = []
  const warnings: string[] = []
  const check = (texts: readonly LayoutChild[], at: Scope, where: string) => {
    for (const text of texts) {
      if (typeof text !== 'string') continue
      for (const path of templatePlaceholders(text)) {
        const resolved = resolveScopePath(path, { models, scope: at, params, mode: 'stored' })
        if (!resolved.ok) problems.push(`${where} "{{${path}}}": ${resolved.message}`)
        else if (resolved.kind === 'field' && resolved.shadows) warnings.push(`${where} "{{${path}}}": ${resolved.shadows}`)
      }
    }
  }
  check(node.children, childScope(node, scope), 'text')
  check(node.fallback ?? [], scope, 'fallback text')
  return { problems, warnings }
}

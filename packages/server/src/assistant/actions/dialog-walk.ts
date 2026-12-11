import { formatText, formChoices, formInputTypes, isLayoutNode, isTrans, scopeValue, walkTree, type FormChoice, type LayoutChild, type LayoutNode, type LayoutValue, type ReaderTexts, type ValueFrame } from '@protobase/layout'
import { fillText, parseTemplatePath, valueText, wholePlaceholder } from '@protobase/schema/internal'
import { both, conditionHolds, not } from './show-conditions'
import type { FunctionAnswer } from './tool-actions'

// A dialog as a client without a browser reads it: its slots filled from what is known, its texts in the reader's
// language, the function reads that can run made, and the inputs it asks for collected. While the answers are not
// known (`form` absent), a read whose query names one waits, and what it holds keeps its slots. A `Show`, `Match` or
// `Switch` fallback that does not draw makes no read and asks nothing; one the walk cannot tell about waits too.

/** What a dialog draws from: the record, the inputs' answers once they are known, and the function reads' answers by name. */
export type DialogValues = { record: Record<string, unknown>; form?: Record<string, unknown>; data: Record<string, unknown> }

/** An input of a dialog as it draws: its texts and default filled, its choices when they are known, and the conditions around it. */
export type DialogInput = {
  name: string
  block: 'Input' | 'Select' | 'Segmented'
  type: 'text' | 'email' | 'number'
  label: string
  help?: string
  required: boolean
  default?: unknown
  /** Whether its default is written in the dialog, with no slot, so it is the same on every run. */
  settled: boolean
  /** Its default has a slot a read that waits for an answer fills, so the walk does not know it yet. */
  waits?: true
  /** A choice's choices; absent on a choice whose list a read that waits gives. */
  choices?: FormChoice[]
  /** A `Select`'s `value`: what it shows, without holding it, until another is chosen. */
  shows?: unknown
  /** The conditions around it that the walk could not tell about; it is asked only while they hold. */
  when: string[]
  /** It sits where nothing draws, so it is not asked: an answer to it is kept but not checked. */
  hidden?: true
}

/** A function read that answered with a problem, by its `<FunctionData>` name. */
export type FailedRead = { read: string; answer: Extract<FunctionAnswer, { ok: false }> }

export type WalkedDialog = { tree: LayoutNode; inputs: DialogInput[]; data: Record<string, unknown>; failed: FailedRead[] }

export type DialogRead = (fn: string, query: Record<string, string>) => Promise<FunctionAnswer>

// Where an element sits: the answers of the function reads around it, whether a record around it is one the walk does
// not have, so a bare name reads nothing it knows, the conditions around it it cannot tell about, which hold its reads
// back, and whether it draws at all.
type At = { frames: ValueFrame[]; unknown: boolean; when: string[]; hidden: boolean }

type Walk = { values: DialogValues; texts?: ReaderTexts; read?: DialogRead; inputs: DialogInput[]; failed: FailedRead[] }

// The blocks whose children draw inside a record of their own, which the walk does not read.
const recordBlocks = new Set(['RecordCard', 'CardRow', 'ReferenceField', 'ReferenceManyField', 'ReferenceArrayField', 'ArrayField', 'RecordsIterator'])

// Props that are filters or conditions: kept as written, as the browser fills them with its own escaping.
const conditionProps = new Set(['filter', 'when', 'working', 'edgeFilter', 'animated', 'dashed', 'dotted', 'query'])

const known = (path: string, values: DialogValues, at: At) => {
  const parsed = parseTemplatePath(path)
  if (!parsed) return false
  if (parsed.kind === 'context') return !at.unknown
  if (parsed.variable === 'root') return true
  if (parsed.variable === 'form') return values.form !== undefined
  if (parsed.variable === 'data') return parsed.names[0] !== undefined && Object.hasOwn(values.data, parsed.names[0])
  return false
}

const valueAt = (path: string, values: DialogValues, at: At) => scopeValue({ stack: at.frames, root: values.record, data: values.data, ...(values.form && { form: values.form }) }, path)

// A text with the slots it knows filled, and the others kept, so a client sees what the browser fills in later
const filledText = (text: string, values: DialogValues, at: At) => fillText(text, (path) => (known(path, values, at) ? valueText(valueAt(path, values, at)) : `{{${path}}}`))

const isElements = (value: LayoutValue): value is LayoutNode | LayoutNode[] => isLayoutNode(value) || (Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))

// A value that is one whole slot it knows is that value, so a list of choices stays a list
const filledValue = (value: LayoutValue, walk: Walk, at: At): LayoutValue => {
  if (typeof value === 'string') {
    const whole = wholePlaceholder(value)
    return whole !== undefined && known(whole, walk.values, at) ? ((valueAt(whole, walk.values, at) ?? null) as LayoutValue) : filledText(value, walk.values, at)
  }
  if (isTrans(value)) return transText(value, walk, at)
  if (Array.isArray(value)) return value.map((item) => filledValue(item, walk, at))
  if (isLayoutNode(value)) return value
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, filledValue(item, walk, at)]))
  return value
}

/** A `<Trans>` as its text in the reader's language, its values filled. */
const transText = (node: LayoutNode, walk: Walk, at: At) => {
  const values = node.props.values
  const filled = typeof values === 'object' && values !== null && !Array.isArray(values) ? filledValue(values, walk, at) : {}
  return formatText(walk.texts, String(node.props.i18nKey), filled as Record<string, unknown>)
}

const textOf = (value: LayoutValue | undefined) => (typeof value === 'string' ? value : value === undefined || value === null ? undefined : valueText(value))

const inputOf = (node: LayoutNode, props: Record<string, LayoutValue>, walk: Walk, at: At): DialogInput => {
  const type = node.type === 'Input' && (props.type === 'email' || props.type === 'number') ? props.type : 'text'
  const help = textOf(props.help)
  const choices = node.type === 'Input' ? undefined : props.choices
  const written = node.props.defaultValue
  return {
    name: String(props.name),
    block: node.type as DialogInput['block'],
    type,
    label: textOf(props.label) ?? String(props.name),
    ...(help !== undefined && { help }),
    required: props.required === true,
    ...(props.defaultValue !== undefined && { default: props.defaultValue }),
    settled: written === undefined || !String(written).includes('{{'),
    ...(written !== undefined && !queryKnown(written, walk, at) && { waits: true as const }),
    // A list still in its slot waits for a read; any other is the choices as the browser reads them
    ...(choices !== undefined && !(typeof choices === 'string' && choices.includes('{{')) && { choices: formChoices(choices) }),
    ...(props.value !== undefined && { shows: props.value }),
    when: at.when,
    ...(at.hidden && { hidden: true as const }),
  }
}

// A read's query as the browser sends it: a slot without a value leaves its parameter out, a list or object goes as JSON
const queryText = (query: Record<string, LayoutValue>) =>
  Object.fromEntries(Object.entries(query).flatMap(([name, value]): Array<[string, string]> => (value === undefined || value === null ? [] : [[name, typeof value === 'object' ? JSON.stringify(value) : String(value)]])))

const queryKnown = (query: LayoutValue, walk: Walk, at: At) => !JSON.stringify(query).match(/\{\{([^{}]*)\}\}/g)?.some((slot) => !known(slot.slice(2, -2).trim(), walk.values, at))

// A read the walk can make now, made; its answer is what its children read first, and `@data.<name>` everywhere after.
// One that does not draw, or may not, reads nothing, as the browser draws it only once it shows.
const readOf = async (node: LayoutNode, walk: Walk, at: At): Promise<At> => {
  const name = String(node.props.name)
  const query = (node.props.query ?? {}) as Record<string, LayoutValue>
  if (at.hidden || at.when.length > 0 || !queryKnown(query, walk, at)) return { ...at, unknown: true }
  if (!walk.read) return { ...at, unknown: true }
  const answer = await walk.read(String(node.props.function), queryText(filledValue(query, walk, at) as Record<string, LayoutValue>))
  if (!answer.ok) {
    walk.failed.push({ read: name, answer })
    return { ...at, unknown: true }
  }
  walk.values.data[name] = answer.value
  return { ...at, frames: [...at.frames, { record: answer.value }] }
}

const isObject = (value: unknown) => typeof value === 'object' && value !== null

// A condition's path as the walk knows it: a dotted one reads into JSON it holds, a property it lacks being undefined,
// and is unknown when its first name holds no JSON, as a relation's key, which the browser follows to its record
const conditionValue = (path: string, walk: Walk, at: At) => {
  if (!known(path, walk.values, at) && (parseTemplatePath(path) || at.unknown)) return
  const [head, ...rest] = path.split('.')
  if (rest.length > 0 && !path.startsWith('@') && !isObject(valueAt(head!, walk.values, at))) return
  return { value: valueAt(path, walk.values, at) }
}

// Whether a condition holds where `at` is, from what the walk knows
const holds = (when: unknown, walk: Walk, at: At) => (typeof when !== 'string' ? true : conditionHolds(when, (path) => conditionValue(path, walk, at)))

// Where the elements a condition guards sit: as they are while it holds, nowhere while it does not, and waiting on it while unknown
const within = (at: At, holding: boolean | undefined, when: string): At =>
  holding === true ? at : holding === false ? { ...at, hidden: true } : { ...at, when: [...at.when, when] }

const walkChild = (child: LayoutChild, walk: Walk, at: At): Promise<LayoutChild> => (typeof child === 'string' ? Promise.resolve(filledText(child, walk.values, at)) : walkNode(child, walk, at))

// In order, as a read may name the answer of one before it
const walkChildren = async (children: readonly LayoutChild[], walk: Walk, at: At) => {
  const walked: LayoutChild[] = []
  for (const child of children) walked.push(await walkChild(child, walk, at))
  return walked
}

const walkProp = async (value: LayoutValue, walk: Walk, at: At): Promise<LayoutValue> => {
  if (!isElements(value)) return filledValue(value, walk, at)
  return Array.isArray(value) ? ((await walkChildren(value, walk, at)) as LayoutValue) : ((await walkNode(value, walk, at)) as LayoutValue)
}

const walkProps = async (node: LayoutNode, walk: Walk, at: At, elementsAt: (name: string) => At) => {
  const props: Record<string, LayoutValue> = {}
  for (const [name, value] of Object.entries(node.props)) props[name] = conditionProps.has(name) ? value : await walkProp(value, walk, isElements(value) ? elementsAt(name) : at)
  return props
}

// A `Switch` draws the first of its `Match`es whose condition holds, else its fallback
const walkSwitch = async (node: LayoutNode, walk: Walk, at: At): Promise<LayoutNode> => {
  let none: boolean | undefined = true
  const nones: string[] = []
  const children: LayoutChild[] = []
  for (const child of node.children) {
    if (typeof child === 'string' || child.custom || child.type !== 'Match') {
      children.push(await walkChild(child, walk, at))
      continue
    }
    const when = String(child.props.when)
    const holding = holds(when, walk, at)
    const inner = within(at, both(none, holding), [...nones, when].join(' AND '))
    children.push({ ...child, children: await walkChildren(child.children, walk, inner) })
    none = both(none, not(holding))
    nones.push(`NOT (${when})`)
  }
  const props = await walkProps(node, walk, at, (name) => (name === 'fallback' ? within(at, none, nones.join(' AND ')) : at))
  return { ...node, props, children }
}

const walkNode = async (node: LayoutNode, walk: Walk, at: At): Promise<LayoutChild> => {
  // A client without the app's component reads its fallback, the inputs in it included
  if (node.custom) return node.fallback ? { ...node, fallback: await walkChildren(node.fallback, walk, at) } : node
  if (node.type === 'Trans') return transText(node, walk, at)
  if (node.type === 'Switch') return walkSwitch(node, walk, at)
  const when = node.type === 'Show' ? String(node.props.when) : undefined
  const holding = when === undefined ? undefined : holds(when, walk, at)
  const props = await walkProps(node, walk, at, (name) => (when !== undefined && name === 'fallback' ? within(at, not(holding), `NOT (${when})`) : at))
  if (formInputTypes.has(node.type)) walk.inputs.push(inputOf(node, props, walk, at))
  const inner = node.type === 'FunctionData' ? await readOf(node, walk, at) : recordBlocks.has(node.type) || node.props.select !== undefined ? { ...at, unknown: true } : when !== undefined ? within(at, holding, when) : at
  return { ...node, props, children: await walkChildren(node.children, walk, inner) }
}

/** The defaults written in the dialog, with no slot, of every input it has, as the browser's form holds them before anything draws. */
export const settledDefaults = (tree: LayoutNode) => {
  const defaults: Record<string, unknown> = {}
  walkTree(tree, (node) => {
    const value = node.props.defaultValue
    if (!node.custom && formInputTypes.has(node.type) && value !== undefined && !String(value).includes('{{')) defaults[String(node.props.name)] = value
  })
  return defaults
}

/**
 * Walks a dialog's tree on `values`: fills what it knows, makes the function reads it can, which add their answers to
 * `values.data`, and collects the inputs in the order they sit. A read that answers with a problem is in `failed`.
 */
export const walkDialog = async (tree: LayoutNode, values: DialogValues, read: DialogRead | undefined, texts?: ReaderTexts): Promise<WalkedDialog> => {
  const walk: Walk = { values, ...(texts && { texts }), ...(read && { read }), inputs: [], failed: [] }
  const walked = await walkNode(tree, walk, { frames: [], unknown: false, when: [], hidden: false })
  return { tree: walked as LayoutNode, inputs: walk.inputs, data: values.data, failed: walk.failed }
}

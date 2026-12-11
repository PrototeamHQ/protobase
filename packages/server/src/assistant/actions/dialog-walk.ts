import { formatText, formChoices, formInputTypes, isLayoutNode, isTrans, scopeValue, type FormChoice, type LayoutChild, type LayoutNode, type LayoutValue, type ReaderTexts, type ValueFrame } from '@protobase/layout'
import { fillText, parseTemplatePath, valueText, wholePlaceholder } from '@protobase/schema/internal'
import type { FunctionAnswer } from './tool-actions'

// A dialog as a client without a browser reads it: its slots filled from what is known, its texts in the reader's
// language, the function reads that can run made, and the inputs it asks for collected. While the answers are not
// known (`form` absent), a read whose query names one waits, and what it holds is left with its slots.

/** What a dialog draws from: the record, the inputs' answers once they are known, and the function reads' answers by name. */
export type DialogValues = { record: Record<string, unknown>; form?: Record<string, unknown>; data: Record<string, unknown> }

/** An input of a dialog as it draws: its texts and default filled, its choices when they are known, and the `Show` conditions around it. */
export type DialogInput = {
  name: string
  block: 'Input' | 'Select' | 'Segmented'
  type: 'text' | 'email' | 'number'
  label: string
  help?: string
  required: boolean
  default?: unknown
  /** A choice's choices; absent on a choice whose list a read that waits gives. */
  choices?: FormChoice[]
  /** A `Select`'s `value`: what it shows, without holding it, until another is chosen. */
  shows?: unknown
  when: string[]
}

/** A function read that answered with a problem, by its `<FunctionData>` name. */
export type FailedRead = { read: string; answer: Extract<FunctionAnswer, { ok: false }> }

export type WalkedDialog = { tree: LayoutNode; inputs: DialogInput[]; data: Record<string, unknown>; failed: FailedRead[] }

export type DialogRead = (fn: string, query: Record<string, string>) => Promise<FunctionAnswer>

// Where an element sits: the answers of the function reads around it, whether a record around it is one the walk does
// not have, so a bare name reads nothing it knows, and the conditions of the `Show`s around it.
type At = { frames: ValueFrame[]; unknown: boolean; when: string[] }

type Walk = { values: DialogValues; texts?: ReaderTexts; read: DialogRead; inputs: DialogInput[]; failed: FailedRead[] }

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

const inputOf = (node: LayoutNode, props: Record<string, LayoutValue>, at: At): DialogInput => {
  const type = node.type === 'Input' && (props.type === 'email' || props.type === 'number') ? props.type : 'text'
  const help = textOf(props.help)
  const choices = node.type === 'Input' ? undefined : props.choices
  return {
    name: String(props.name),
    block: node.type as DialogInput['block'],
    type,
    label: textOf(props.label) ?? String(props.name),
    ...(help !== undefined && { help }),
    required: props.required === true,
    ...(props.defaultValue !== undefined && { default: props.defaultValue }),
    // A list still in its slot waits for a read; any other is the choices as the browser reads them
    ...(choices !== undefined && !(typeof choices === 'string' && choices.includes('{{')) && { choices: formChoices(choices) }),
    ...(props.value !== undefined && { shows: props.value }),
    when: at.when,
  }
}

// A read's query as the browser sends it: a slot without a value leaves its parameter out, a list or object goes as JSON
const queryText = (query: Record<string, LayoutValue>) =>
  Object.fromEntries(Object.entries(query).flatMap(([name, value]): Array<[string, string]> => (value === undefined || value === null ? [] : [[name, typeof value === 'object' ? JSON.stringify(value) : String(value)]])))

const queryKnown = (query: LayoutValue, walk: Walk, at: At) => !JSON.stringify(query).match(/\{\{([^{}]*)\}\}/g)?.some((slot) => !known(slot.slice(2, -2).trim(), walk.values, at))

// A read the walk can make now, made; its answer is what its children read first, and `@data.<name>` everywhere after
const readOf = async (node: LayoutNode, walk: Walk, at: At): Promise<At> => {
  const name = String(node.props.name)
  const query = (node.props.query ?? {}) as Record<string, LayoutValue>
  if (!queryKnown(query, walk, at)) return { ...at, unknown: true }
  const answer = await walk.read(String(node.props.function), queryText(filledValue(query, walk, at) as Record<string, LayoutValue>))
  if (!answer.ok) {
    walk.failed.push({ read: name, answer })
    return { ...at, unknown: true }
  }
  walk.values.data[name] = answer.value
  return { ...at, frames: [...at.frames, { record: answer.value }] }
}

const walkChild = (child: LayoutChild, walk: Walk, at: At): Promise<LayoutChild> => (typeof child === 'string' ? Promise.resolve(filledText(child, walk.values, at)) : walkNode(child, walk, at))

const walkNode = async (node: LayoutNode, walk: Walk, at: At): Promise<LayoutChild> => {
  if (node.custom) return node
  if (node.type === 'Trans') return transText(node, walk, at)
  const props = Object.fromEntries(Object.entries(node.props).map(([name, value]) => [name, conditionProps.has(name) ? value : filledValue(value, walk, at)]))
  if (formInputTypes.has(node.type)) {
    const input = inputOf(node, props, at)
    walk.inputs.push(input)
    // An input left unanswered holds its default, as the browser's form does, which later slots read
    const { form } = walk.values
    if (form && !Object.hasOwn(form, input.name) && input.default !== undefined) form[input.name] = input.default
  }
  const inner = node.type === 'FunctionData' ? await readOf(node, walk, at) : recordBlocks.has(node.type) || node.props.select !== undefined ? { ...at, unknown: true } : node.type === 'Show' && typeof node.props.when === 'string' ? { ...at, when: [...at.when, node.props.when] } : at
  const children: LayoutChild[] = []
  // In order, as a read may name the answer of one before it
  for (const child of node.children) children.push(await walkChild(child, walk, inner))
  return { ...node, props, children }
}

/**
 * Walks a dialog's tree on `values`: fills what it knows, makes the function reads it can, which add their answers to
 * `values.data`, and collects the inputs in the order they sit. A read that answers with a problem is in `failed`.
 */
export const walkDialog = async (tree: LayoutNode, values: DialogValues, read: DialogRead, texts?: ReaderTexts): Promise<WalkedDialog> => {
  const walk: Walk = { values, ...(texts && { texts }), read, inputs: [], failed: [] }
  const walked = await walkNode(tree, walk, { frames: [], unknown: false, when: [] })
  return { tree: walked as LayoutNode, inputs: walk.inputs, data: values.data, failed: walk.failed }
}

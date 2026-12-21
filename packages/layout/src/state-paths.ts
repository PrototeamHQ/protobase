import { parseCondition } from './condition'
import { sampleSlots } from './filter-slots'

// The state Protobase owns that a block tree reads in its conditions and `{{…}}` slots, beside the records around it:
// a form's own (`@form.valid`), an action's run (`@action.<name>.running`), a read's (`@read.<name>.loading`), whether a
// `Reveal` shows its secret (`@reveal.<name>.shown`), whether a dialog is open (`@dialog.open`) and the theme (`@theme.dark`). The app draws each through a store, so a block reading
// one draws again when that value alone changes.

/** What `@form.<state>` reads of the form around it, next to `@form.<input>`; no input may take one of these names. */
export const formStates = ['filled', 'answered', 'valid', 'dirty', 'sending', 'failed', 'sent', 'error', 'errors', 'has', 'ok'] as const

/** What `@action.<name>.<state>` reads of an action's runs since the page opened. */
export const actionStates = ['running', 'failed', 'error', 'ran', 'answer'] as const

/** What `@read.<name>.<state>` reads of a named function read. */
export const readStates = ['loading', 'refreshing', 'failed', 'error', 'value'] as const

/** The variables whose values are state the app holds, not data the page read. */
export const stateVariables = ['action', 'read', 'reveal', 'open', 'dialog', 'theme'] as const

const formStateSet: ReadonlySet<string> = new Set(formStates)

/** Whether `@form.<name>` reads the form's own state rather than an input's answer. */
export const isFormState = (name: string | undefined) => name !== undefined && formStateSet.has(name)

/** Whether a dotted path reads state the app holds: `@action`, `@read`, `@dialog`, `@theme`, or the form's own. */
export const isStatePath = (path: string) => {
  const [head, name] = path.split('.')
  if (head === '@form') return isFormState(name)
  return stateVariables.some((variable) => head === `@${variable}`)
}

const listed = (names: readonly string[]) => names.join(', ')

/**
 * What is wrong with a state path's shape, such as `@read.devices.rows` or `@dialog.closed`; `undefined` for one it can
 * read. Whether an action or a read of that name is on the page is checked with the page (see `stateNameProblems`).
 */
export const statePathProblem = (variable: string, names: readonly string[], text: string): string | undefined => {
  const [first, second] = names
  if (variable === 'form') {
    if (first !== 'errors' && first !== 'has' && first !== 'ok') return names.length === 1 ? undefined : `"${text}": @form.${first} is the form's own state and has no parts`
    return names.length === 2 ? undefined : `"${text}": @form.${first} takes one input's name, such as @form.${first}.email`
  }
  if (variable === 'action') {
    if (first === undefined || second === undefined) return `"${text}": @action takes an action's name and one of ${listed(actionStates)}, such as @action.merge.running`
    if (!(actionStates as readonly string[]).includes(second)) return `"${text}": "${second}" is not one of ${listed(actionStates)}`
    if (second === 'answer') return names.length >= 3 ? undefined : `"${text}": @action.${first}.answer takes the name of one of its flow's calls, such as @action.${first}.answer.<call>`
    return names.length === 2 ? undefined : `"${text}": @action.${first}.${second} has no parts`
  }
  if (variable === 'read') {
    if (first === undefined || second === undefined) return `"${text}": @read takes a read's name and one of ${listed(readStates)}, such as @read.devices.loading`
    if (!(readStates as readonly string[]).includes(second)) return `"${text}": "${second}" is not one of ${listed(readStates)}; a read's rows are @read.${first}.value.<list>`
    return second === 'value' || names.length === 2 ? undefined : `"${text}": @read.${first}.${second} has no parts`
  }
  if (variable === 'reveal') return first !== undefined && second === 'shown' && names.length === 2 ? undefined : `"${text}": @reveal takes a Reveal's field or reveal and shown, such as @reveal.api_key.shown`
  if (variable === 'open') return first !== undefined && names.length === 1 ? undefined : `"${text}": @open takes an Open's name, such as @open.address`
  if (variable === 'dialog') return names.length === 1 && first === 'open' ? undefined : `"${text}": @dialog reads @dialog.open, whether a dialog is open over the page`
  if (variable === 'theme') return names.length === 1 && first === 'dark' ? undefined : `"${text}": @theme reads @theme.dark, whether the app is drawn dark`
  return `"${text}": @${variable} is no state the app holds`
}

const stateReference = /^@(action|read|reveal|open)\.([A-Za-z_][A-Za-z0-9_]*)/

// The paths a text names: its `{{…}}` slots and, when the text is a condition, its members. A text a block shows is
// no condition, so an email address in it names nothing, nor does a quoted value in a condition.
const textReads = (text: string) => {
  const { text: sampled, slots } = sampleSlots(text)
  const parsed = parseCondition(sampled)
  return [...slots.map((slot) => slot.path), ...(parsed.ok ? parsed.paths : [])]
}

const isElement = (value: unknown) => typeof value === 'object' && value !== null && 'type' in value && 'props' in value

// Every text of an element's props, nested lists and objects included, but the elements in them, which draw on their own
const propTexts = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(propTexts)
  if (typeof value === 'object' && value !== null && !isElement(value)) return Object.values(value).flatMap(propTexts)
  return []
}

type Named = { type: string; custom?: boolean; props: Record<string, unknown>; children: ReadonlyArray<Named | string>; fallback?: ReadonlyArray<Named | string> }

// The paths an element names in its conditions and slots, and not in the plain text it shows, such as an email address
const pathsRead = (node: Named) => [...propTexts(node.props), ...[...node.children, ...(node.fallback ?? [])].filter((child) => typeof child === 'string')].flatMap(textReads)

/**
 * What `@action.<name>` and `@read.<name>` in a tree's conditions and slots name that it does not hold: an action is
 * one of its `<Action>` blocks, which run it and say how its runs go, and a read one of its named `<FunctionData>`s.
 * `actions` false skips the actions, as a dialog's are on the page that opens it.
 */
export const stateNameProblems = (tree: Named, { actions = true }: { actions?: boolean } = {}): string[] => {
  const held = { action: new Set<string>(), read: new Set<string>(), reveal: new Set<string>(), open: new Set<string>() }
  const used: Array<{ variable: 'action' | 'read' | 'reveal' | 'open'; name: string }> = []
  const visit = (node: Named) => {
    if (!node.custom && node.type === 'Action' && typeof node.props.name === 'string') held.action.add(node.props.name)
    // A Connect reads its site's address as a FunctionData reads its function: @read.<name> says how that went
    if (!node.custom && (node.type === 'FunctionData' || node.type === 'Connect') && typeof node.props.name === 'string') held.read.add(node.props.name)
    if (!node.custom && node.type === 'Reveal') held.reveal.add(String(node.props.field ?? node.props.reveal))
    if (!node.custom && node.type === 'Open' && typeof node.props.name === 'string') held.open.add(node.props.name)
    // A Close, and a form that closes one once sent, name the Open they close
    if (!node.custom && node.type === 'Close' && typeof node.props.name === 'string') used.push({ variable: 'open', name: node.props.name })
    if (!node.custom && node.type === 'Form' && typeof node.props.closes === 'string') used.push({ variable: 'open', name: node.props.closes })
    for (const path of pathsRead(node)) {
      const [, variable, name] = path.match(stateReference) ?? []
      if (variable !== undefined) used.push({ variable: variable as 'action' | 'read' | 'reveal' | 'open', name: name! })
    }
    for (const value of Object.values(node.props)) for (const element of [value].flat()) if (isElement(element)) visit(element as Named)
    // A fallback draws in the element's place, so what it holds and names counts as the tree's, as walkTree visits it
    for (const child of [...node.children, ...(node.fallback ?? [])]) {
      if (typeof child === 'string') continue
      visit(child)
    }
  }
  visit(tree)
  const seen = new Set<string>()
  return used.flatMap(({ variable, name }) => {
    const key = `${variable}.${name}`
    if (seen.has(key) || held[variable].has(name) || (variable === 'action' && !actions)) return []
    seen.add(key)
    if (variable === 'action') return [`"@action.${name}": no <Action name="${name}"> on the page runs it, whose runs it reads`]
    if (variable === 'open') return [`"@open.${name}": no <Open name="${name}"> on the page opens it`]
    if (variable === 'reveal') return [`"@reveal.${name}": no <Reveal field="${name}"> or <Reveal reveal="${name}"> on the page shows it`]
    return [`"@read.${name}": no <FunctionData name="${name}"> on the page reads it`]
  })
}

// Every element of a tree, its props' elements and fallbacks included
const elementsOf = (node: Named): Named[] => [
  node,
  ...Object.values(node.props).flatMap((value) => [value].flat().filter(isElement) as Named[]).flatMap(elementsOf),
  ...[...node.children, ...(node.fallback ?? [])].flatMap((child) => (typeof child === 'string' ? [] : elementsOf(child))),
]

/**
 * What a tree the server draws, a document or an email, names of the state only a page in the browser holds: its
 * actions' runs, its reads, its dialogs and its theme, which would draw as nothing there.
 */
export const browserStateProblems = (tree: Named): string[] => {
  const named = elementsOf(tree).flatMap(pathsRead).filter((path) => stateVariables.some((variable) => path.split('.')[0] === `@${variable}`))
  return [...new Set(named)].map((path) => `"${path}" is state a page holds in the browser, which a document or an email drawn on the server has none of`)
}

const statePathText = /@(?:form|action|read|reveal|open|dialog|theme)(?:\.[A-Za-z_][A-Za-z0-9_]*)+/g

/**
 * The state paths `value` names anywhere in its texts, such as a block's props or a condition: what a reader of them
 * subscribes to, known before it draws.
 */
export const statePathsIn = (value: unknown): string[] => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null)
  return [...new Set(text.match(statePathText) ?? [])].filter(isStatePath)
}

import { isLayoutNode, type LayoutChild, type LayoutNode, type LayoutValue, type NamedTreeModel, type TreePropKind } from './node'
import { filterProps } from './scope-values'

// A named tree's body reads its props as `{{@props.<name>}}` slots in text and props, and as `@props.<name>` names in
// conditions. A use's values replace them: a slot that is a whole value takes the value as it is, elements too; one
// inside text takes its text, escaped when it is quoted in a condition; a name in a condition takes a literal.

/** The values of one use of a named tree, by prop. */
export type TreeValues = Readonly<Record<string, LayoutValue | undefined>>

const slot = /(["'])\{\{\s*@props\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}\1|\{\{\s*@props\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g
const whole = /^\{\{\s*@props\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/
const bareName = /^@props\.([A-Za-z_][A-Za-z0-9_]*)/
const anyReference = /@props\.([A-Za-z_][A-Za-z0-9_]*)/g

const isObject = (value: LayoutValue): value is { [key: string]: LayoutValue } => typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: LayoutValue | undefined) => (value === undefined || value === null ? '' : String(value))

// A use's value of `name`, its own only, so a prop called `constructor` that the use leaves out reads nothing
const valueOf = (values: TreeValues, name: string) => (Object.hasOwn(values, name) ? values[name] : undefined)

const inlineSlot = /^\{\{\s*@props\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/

// A condition's `{{@props.<name>}}` slots filled with their text, escaped for the quote around them wherever they sit
// in one, such as `'prefix {{@props.value}}'`
const fillQuotedSlots = (source: string, values: TreeValues) => {
  let out = ''
  let quote: string | undefined
  for (let at = 0; at < source.length; ) {
    const char = source[at]!
    const filled = inlineSlot.exec(source.slice(at))
    if (filled) {
      const value = text(valueOf(values, filled[1]!))
      out += quote === undefined ? value : value.replace(/\\/g, '\\\\').replaceAll(quote, `\\${quote}`)
      at += filled[0].length
      continue
    }
    if (quote !== undefined && char === '\\') {
      out += source.slice(at, at + 2)
      at += 2
      continue
    }
    if (quote === undefined && (char === '"' || char === "'")) quote = char
    else if (char === quote) quote = undefined
    out += char
    at++
  }
  return out
}

// A string's text outside quotes and `{{…}}` slots is where a condition's names are: `visit` sees each `@props.<name>`
// there and gives what replaces it
const replaceNames = (source: string, visit: (name: string) => string) => {
  let out = ''
  let quote: string | undefined
  for (let at = 0; at < source.length; ) {
    const char = source[at]!
    if (quote !== undefined) {
      const escaped = char === '\\' ? source.slice(at, at + 2) : char
      out += escaped
      if (char === quote) quote = undefined
      at += escaped.length
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      out += char
      at++
      continue
    }
    if (source.startsWith('{{', at)) {
      const end = source.indexOf('}}', at)
      const until = end === -1 ? source.length : end + 2
      out += source.slice(at, until)
      at = until
      continue
    }
    const name = bareName.exec(source.slice(at))
    if (name && !/[\w.]/.test(source[at - 1] ?? '')) {
      out += visit(name[1]!)
      at += name[0].length
      continue
    }
    out += char
    at++
  }
  return out
}

// A value as a condition's literal: text quoted, a number or boolean as it is, nothing as null
const literal = (value: LayoutValue | undefined) => (typeof value === 'string' ? JSON.stringify(value) : typeof value === 'number' || typeof value === 'boolean' ? String(value) : 'null')

const fillText = (source: string, values: TreeValues) => source.replace(slot, (_, quote?: string, quoted?: string, bare?: string) => (quote ? `${quote}${text(valueOf(values, quoted!)).replace(/\\/g, '\\\\').replaceAll(quote, `\\${quote}`)}${quote}` : text(valueOf(values, bare!))))

const fillCondition = (source: string, values: TreeValues) => fillQuotedSlots(replaceNames(source, (name) => literal(valueOf(values, name))), values)

const fillValue = (value: LayoutValue, values: TreeValues, condition: boolean): LayoutValue | undefined => {
  if (typeof value === 'string') {
    const name = whole.exec(value)?.[1]
    if (name !== undefined) return valueOf(values, name)
    return condition ? fillCondition(value, values) : fillText(value, values)
  }
  if (isLayoutNode(value)) return fillNode(value, values)
  // A list keeps its nesting and its nulls; an item that is a whole slot of a list, such as forwarded children, gives
  // its items in its place, and one left out goes
  if (Array.isArray(value))
    return value.flatMap((item) => {
      const filled = fillValue(item, values, condition)
      if (filled === undefined) return []
      return typeof item === 'string' && whole.test(item) && Array.isArray(filled) ? filled : [filled]
    })
  if (isObject(value)) return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => (item === undefined ? [] : ((filled) => (filled === undefined ? [] : [[key, filled]]))(fillValue(item, values, condition)))))
  return value
}

/** Children with the use's values in place of the props they read; a whole slot of elements becomes those elements. */
export const fillChildren = (children: readonly LayoutChild[], values: TreeValues): LayoutChild[] =>
  children.flatMap((child): LayoutChild[] => {
    if (typeof child !== 'string') return [fillNode(child, values)]
    const name = whole.exec(child)?.[1]
    if (name === undefined) return [fillText(child, values)]
    const value = valueOf(values, name)
    if (value === undefined || value === null) return []
    if (isLayoutNode(value)) return [value]
    if (Array.isArray(value)) return value.flatMap((item): LayoutChild[] => (isLayoutNode(item) || typeof item === 'string' ? [item] : []))
    return [text(value)]
  })

// An element of the body with the values in its props, children and fallback. A named tree used inside keeps its own
// body, which reads its own props.
const fillNode = (node: LayoutNode, values: TreeValues): LayoutNode => {
  const props = Object.fromEntries(Object.entries(node.props).flatMap(([name, value]) => ((filled) => (filled === undefined ? [] : [[name, filled]]))(fillValue(value, values, filterProps.includes(name)))))
  return { ...node, props, children: fillChildren(node.children, values), ...(node.fallback && { fallback: fillChildren(node.fallback, values) }) }
}

// Every string of the body with whether it is a condition prop's: its props', children's and fallbacks', not those of
// a named tree's own body
const bodyStrings = (children: readonly LayoutChild[]): Array<{ text: string; condition: boolean; whole: boolean }> => {
  const found: Array<{ text: string; condition: boolean; whole: boolean }> = []
  const value = (item: LayoutValue, condition: boolean) => {
    if (typeof item === 'string') found.push({ text: item, condition, whole: true })
    else if (isLayoutNode(item)) node(item)
    else if (Array.isArray(item)) item.forEach((inner) => value(inner, condition))
    else if (isObject(item)) Object.values(item).forEach((inner) => value(inner, condition))
  }
  const node = (element: LayoutNode) => {
    for (const [name, item] of Object.entries(element.props)) value(item, filterProps.includes(name))
    list(element.children)
    list(element.fallback ?? [])
  }
  const list = (items: readonly LayoutChild[]) => items.forEach((child) => (typeof child === 'string' ? found.push({ text: child, condition: false, whole: true }) : node(child)))
  list(children)
  return found
}

/**
 * What is wrong with how a body reads its declared props: a prop it does not declare, and elements anywhere but as a
 * whole value or child, `{{@props.content}}`.
 */
export const bodyPropProblems = (children: readonly LayoutChild[], props: NamedTreeModel['props']): string[] => {
  const problems = new Set<string>()
  for (const { text: source, condition } of bodyStrings(children)) {
    for (const match of source.matchAll(anyReference)) {
      const name = match[1]!
      const declared = Object.hasOwn(props, name) ? props[name] : undefined
      if (!declared) problems.add(`reads @props.${name}, which it does not declare`)
      else if (declared.kind === 'elements' && (condition || !whole.test(source))) problems.add(`reads the elements of @props.${name} inside text or a condition; place them as a whole child or prop, {{@props.${name}}}`)
    }
  }
  return [...problems]
}

const kindNames: Record<TreePropKind, string> = { text: 'text', number: 'a number', boolean: 'true or false', field: "a field's name", condition: 'an AIP-160 condition', elements: 'elements' }

const isKind = (kind: TreePropKind, value: LayoutValue) => {
  switch (kind) {
    case 'text':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number'
    case 'boolean':
      return typeof value === 'boolean'
    case 'field':
    case 'condition':
      return typeof value === 'string' && value.trim() !== ''
    case 'elements':
      return typeof value === 'string' || isLayoutNode(value) || (Array.isArray(value) && value.every((item) => typeof item === 'string' || isLayoutNode(item)))
  }
}

/** What is wrong with the values one use gives: a prop it does not declare, one it needs that is missing, or a value of another kind. */
export const valueProblems = (model: NamedTreeModel, values: TreeValues): string[] => {
  const unknown = Object.keys(values).filter((name) => !Object.hasOwn(model.props, name))
  const takes = Object.keys(model.props)
  return [
    ...unknown.map((name) => `${model.name} has no prop "${name}"; ${takes.length > 0 ? `it takes ${takes.join(', ')}` : 'it takes none'}`),
    ...Object.entries(model.props).flatMap(([name, { kind, optional }]) => {
      const value = valueOf(values, name)
      if (value === undefined) return optional ? [] : [`${model.name} needs the prop "${name}"`]
      return isKind(kind, value) ? [] : [`${model.name}'s prop "${name}" must be ${kindNames[kind]}, not ${JSON.stringify(value)}`]
    }),
  ]
}

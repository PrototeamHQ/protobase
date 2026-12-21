import type { LayoutNode } from '@protobase/layout'

const bareSlot = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g

// A tree's texts with each `{{name}}` of a field the caller may not read emptied, so no hidden field's name leaves the
// server; a name the record does not have was refused as the server started, so every other bare name is hidden
export const withoutHiddenSlots = (node: LayoutNode, readable: readonly string[]): LayoutNode => {
  const known = new Set(readable)
  const text = (value: string) => value.replace(bareSlot, (slot, name: string) => (known.has(name) ? slot : ''))
  const value = (item: unknown): unknown => {
    if (typeof item === 'string') return text(item)
    if (Array.isArray(item)) return item.map(value)
    if (typeof item === 'object' && item !== null && 'type' in item && 'props' in item) return withoutHiddenSlots(item as LayoutNode, readable)
    if (typeof item === 'object' && item !== null) return Object.fromEntries(Object.entries(item).map(([key, inner]) => [key, value(inner)]))
    return item
  }
  return { ...node, props: value(node.props) as LayoutNode['props'], children: node.children.map((child) => (typeof child === 'string' ? text(child) : withoutHiddenSlots(child, readable))) }
}

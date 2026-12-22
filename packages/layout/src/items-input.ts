import type { Styled } from './block-props'
import type { TextLine } from './text-lines'
import { defineBlock } from './create-node'
import { isLayoutNode, type LayoutChildren, type LayoutNode } from './node'

// A list of items to pick from, each with inputs of its own, such as the VMs a host has to import, each with the name it
// gets and the network each of its NICs joins. Its form value is the items ticked, each item with what its inputs hold.

/** A text, or a `<Trans i18nKey="..." />` in the reader's language. */
/** A text it shows: a text, a `<Trans>`, or lines of which it shows the first whose `when` holds. */
type Shown = string | LayoutNode | TextLine[]

/**
 * Items an API function answers, page by page: `GET /api/functions/<function>` with `query`, its slots filled where the
 * input draws, again when a value in it changes, answering `{ items, total?, next_page_token? }`; the next page is read
 * with `page_token`, while the answer names one. With `body` instead, each page is read by `POST` with it, `page_token`
 * among it, so what it holds, such as a session with another host, never sits in an address or a log of one.
 */
export type FunctionItems = { function: string; query?: Record<string, string | number | boolean | null>; body?: Record<string, unknown> }

/**
 * Each item of `items` under its `heading`, with its `detail` under it, a box to tick it, `tick`, and while it is ticked
 * its children, which sit in the item, so `{{name}}` reads a key of it, and whose inputs are its own: `@form.<input>`
 * inside one reads that item's. An item for which `blocked`, a condition over it, holds cannot be ticked and shows
 * `blockedText` instead. `@form.<name>` is the list of the items ticked, each the item with its inputs' values on top,
 * so `{{@form.<name>.name}}` reads one's name where a page form's `each` makes a record of each. With `ticked`, every item
 * that may be starts ticked; `required` refuses none ticked. An `ItemsInput` may sit in another's item, such as a VM's
 * NICs, and its value is then one key of that item's.
 */
export type ItemsInputProps = {
  name: string
  label: Shown | false
  help?: Shown
  required?: boolean
  /** A list, one slot holding one, such as `"{{@data.file.vms}}"`, or the pages an API function answers. */
  items: string | FunctionItems
  /** The key of an item that tells it from the others, such as `id`, so its tick and answers stay with it when the list is read again and something else of it changed. With a list one slot holds it takes `listKey` too. */
  itemKey?: string
  /**
   * What a list one slot holds belongs to, such as `"{{@form.host}}"`: once it changes the items are others, though
   * their keys be the same, and no tick or answer carries over. Without it such a list is another one unless it only grew.
   */
  listKey?: string
  heading?: string
  detail?: string
  tick?: Shown
  blocked?: string
  blockedText?: string
  ticked?: boolean
  /** `false` takes every item, with no box to tick, such as each NIC of a VM, which each asks for its network. */
  pick?: boolean
  /** The button that reads the next page, under "N of M" while there are more; "More" by default. */
  more?: Shown
  /** What the line over it says of how many show, `{shown}` and `{total}` the numbers, such as `"{shown} of {total} VMs"`. */
  countText?: string
  children?: LayoutChildren
}

export const ItemsInput = defineBlock<ItemsInputProps & Styled>('ItemsInput', false)

/** Whether `node` is a list of items with inputs of their own, whose inputs are no inputs of the form around it. */
export const isItemsInput = (node: LayoutNode) => !node.custom && node.type === 'ItemsInput'

/** The function an `ItemsInput`'s items come from, when they do. */
export const functionItemsOf = (node: LayoutNode): FunctionItems | undefined => {
  const items = node.props.items
  return isItemsInput(node) && typeof items === 'object' && items !== null && !Array.isArray(items) && !isLayoutNode(items) ? (items as unknown as FunctionItems) : undefined
}

const elementsOf = (value: unknown): LayoutNode[] => (Array.isArray(value) ? value : [value]).filter((item): item is LayoutNode => typeof item === 'object' && item !== null && isLayoutNode(item as LayoutNode))

/**
 * Calls `visit` for every element of `tree` that belongs to its own form, parents first: not the children of an
 * `ItemsInput`, whose inputs are each item's own, though the `ItemsInput` itself is one.
 */
export const walkOwnForm = (tree: LayoutNode, visit: (node: LayoutNode) => void) => {
  visit(tree)
  if (isItemsInput(tree)) return
  for (const child of tree.children) if (typeof child !== 'string') walkOwnForm(child, visit)
  for (const value of Object.values(tree.props)) for (const element of elementsOf(value)) walkOwnForm(element, visit)
  for (const child of tree.fallback ?? []) if (typeof child !== 'string') walkOwnForm(child, visit)
}

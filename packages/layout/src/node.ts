import type { FrameRead, FrameSpec } from './frame-spec'

/** A static value a layout prop may hold: what survives `JSON.stringify` unchanged, plus elements (also plain data). */
export type LayoutValue = string | number | boolean | null | LayoutValue[] | { [key: string]: LayoutValue }

/**
 * Which props of a block that reads records name what it reads: the resource, its filter, its sort, the fields it
 * draws and how many records it reads, so a page's reads can be planned from the tree. A block without one reads
 * nothing of its own. `fields` is a prop, or several, each holding a field name or a list of them. `select` is the
 * prop naming the page parameter that holds the key of the record chosen among them, inside which its children draw.
 */
export type BlockReads = {
  resource: string
  filter?: string
  sort?: string
  fields?: string | string[]
  limit?: string
  /** The prop that, `true`, makes the read hold every record it finds, page after page, instead of one page. */
  all?: string
  select?: string
}

/**
 * What an element that is no built-in block, a frame element, reads: one read, or several, each named by the prop of
 * its resource (`nodes`, `edges`), as the page's plan names them.
 */
export type ComponentReads = BlockReads | BlockReads[]

/** One element of a layout tree. Plain data: it is sent to the browser as JSON and rendered there. */
export type LayoutNode = {
  /** A built-in block (`Table`), or a frame element's or named tree's name. */
  type: string
  props: Record<string, LayoutValue>
  children: LayoutChild[]
  /** Set on an element that is no built-in block, such as a frame element, which the app draws in a sandboxed frame. */
  custom?: true
  /**
   * What a client draws in place of such an element where it does not draw it, such as a frame without its page:
   * elements and text, or none to draw nothing. Absent when the element declares no fallback.
   */
  fallback?: LayoutChild[]
  /** Which of its props name what it reads, as its `frame()` declares, so the page's plan reads it. */
  reads?: ComponentReads
  /** Set on frame elements (`frame()`): the app's bundle drawn in a sandboxed frame, and what the host lets it do. */
  frame?: FrameSpec
  /**
   * The named tree an element of type `Component` uses, as `tree()` declares it, which the server expands in place as it
   * starts: never served.
   */
  tree?: NamedTreeModel
  /** The named tree this element was expanded from, such as `DueBadge`, so errors and dev tools name it. */
  from?: string
}

/** The context a named tree must sit in: a record's, a list's, a form's (a dialog's or a create page's), or any place on a page. */
export type TreeNeeds = 'record' | 'list' | 'form' | 'page'

/** What a named tree's prop holds: text, a number, a boolean, a field's name, an AIP-160 condition, or elements. */
export type TreePropKind = 'text' | 'number' | 'boolean' | 'field' | 'condition' | 'elements'

/** A named tree as the server expands it: its body reads its props as `@props.<name>`. */
export type NamedTreeModel = {
  name: string
  /** The file that declared it, as far as the stack says, for the error on two trees of one name. */
  file: string
  needs: TreeNeeds
  /** The fields the record around it must have. */
  fields: string[]
  /** Each prop's kind, and whether a use may leave it out. */
  props: Record<string, { kind: TreePropKind; optional: boolean }>
  body: LayoutChild[]
}

export type LayoutChild = LayoutNode | string

/** What JSX accepts as children; `null`, `undefined` and booleans render nothing, like in React. */
export type LayoutChildren = LayoutChild | number | boolean | null | undefined | LayoutChildren[]

/** A block as JSX sees it: called by the runtime with its props, it describes one element. */
export type Block<P> = ((props: P) => LayoutNode) & {
  readonly blockName: string
  readonly custom: boolean
  readonly fallback?: LayoutChild[]
  readonly reads?: ComponentReads
  readonly frame?: FrameSpec
  readonly frameReads?: Record<string, FrameRead>
  /** Set on a named tree, whose uses are elements of type `Component`. */
  readonly tree?: NamedTreeModel
}

export const isLayoutNode = (value: unknown): value is LayoutNode =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as LayoutNode).type === 'string' && Array.isArray((value as LayoutNode).children)

/** An element's props without the elements it holds (`actions={...}`), which are walked as elements of their own. */
export const dataProps = (node: LayoutNode) =>
  Object.fromEntries(Object.entries(node.props).filter(([, value]) => !isLayoutNode(value) && !(Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))))

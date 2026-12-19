import { defineBlock } from './create-node'
import type { LayoutChildren, LayoutNode } from './node'

// A record's focus page as blocks (`.record({ focus: true, tree })`): the page around a tree, and the parts that fill
// its bar, notice strip and side panels from anywhere inside it. The framework adds the record's Save, its state, the
// notices of a save and the view's declared actions; a tree never lists actions of its own.

/** The bar's zones, left to right: what shows, tools for the surface, how the work stands, the page's buttons. */
export type FocusZone = 'mode' | 'controls' | 'state' | 'secondary' | 'primary'

export const focusZones: readonly FocusZone[] = ['mode', 'controls', 'state', 'secondary', 'primary']

/** How urgent a notice is; one shows at a time, in this order. */
export type FocusNoticeLevel = 'refused' | 'conflict' | 'draft' | 'info'

export const focusNoticeLevels: readonly FocusNoticeLevel[] = ['refused', 'conflict', 'draft', 'info']

/** The root of a focus tree: its children are the surface, and the parts below fill the page around it. */
export type FocusPageProps = {
  /** What the page shows, its hidden heading, `{{field}}` slots filled from the record; the record's title when omitted. */
  label?: string
  children?: LayoutChildren
}

export type FocusSlotProps = {
  /** The bar's zone its children draw in. A `primary` of the tree's moves Save to `secondary`; a `state` replaces the framework's. */
  zone: FocusZone
  /** Shows only while nothing else fills the zone. */
  fallback?: boolean
  children?: LayoutChildren
}

export type FocusActionsProps = {
  /** Declared actions of the record's view, by name, shown by name in the bar while there is room, at most two; the others stay behind "...". */
  names: string[]
}

export type FocusNoticeProps = {
  level: FocusNoticeLevel
  /** The notice's buttons, at its end, such as an `Action`. */
  actions?: LayoutNode | LayoutNode[]
  children?: LayoutChildren
}

export type FocusPanelProps = {
  /** The panel's name in the record's address (`?panel=<name>`), which opens it. */
  name: string
  title: string
  /** Which side of the surface it takes: `end`, the default, or `start`. */
  side?: 'start' | 'end'
  /** The bar's zone where a link that opens and closes it sits, named after its `title`; none when omitted. */
  opener?: FocusZone
  children?: LayoutChildren
}

export const FocusPage = defineBlock<FocusPageProps>('FocusPage', false)
export const FocusSlot = defineBlock<FocusSlotProps>('FocusSlot', false)
export const FocusActions = defineBlock<FocusActionsProps>('FocusActions', false)
export const FocusNotice = defineBlock<FocusNoticeProps>('FocusNotice', false)
export const FocusPanel = defineBlock<FocusPanelProps>('FocusPanel', false)

/** The blocks that fill a focus page, which sit only in a tree whose root is a `FocusPage`. */
export const focusParts: ReadonlySet<string> = new Set(['FocusSlot', 'FocusActions', 'FocusNotice', 'FocusPanel', 'ShownFile'])

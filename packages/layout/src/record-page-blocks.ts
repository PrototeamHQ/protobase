import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

// The blocks of a resource's record page (`/<resource>/<key>`). `RecordPage` is its root: it holds the record, its
// form while it is edited and the actions on it, and draws only its children. Each other block draws one part of the
// page from that state and the view's config, wherever the tree places it, and adapts itself to a phone. None draws
// outside a record page.

/** A record page block with children of its own. */
export type RecordFrameProps = Styled & { children?: LayoutChildren }

const leaf = <P>(name: string) => defineBlock<P & Styled>(name, false)

/** The record page's root: the record and its form, its children drawn one under another, and on a phone the form's Save bar. Without children it draws the default page. */
export const RecordPage = defineBlock<RecordFrameProps>('RecordPage', false)
/** The record's title and the badge beside it. */
export const RecordTitle = leaf<Record<string, never>>('RecordTitle')
/** What the form says about itself: a save that failed, changes kept from before, and lines someone else changed. */
export const RecordNotices = leaf<Record<string, never>>('RecordNotices')
/** The main column and the sidebar beside it on a wider screen, one under the other on a phone. */
export const RecordColumns = defineBlock<RecordFrameProps>('RecordColumns', false)
/**
 * The main column: the view's record items (`.layout(...)`), each `l.*` item a block of its own, such as `RecordSection` for
 * `l.section` and `Related` for `l.related`, the record's fields in one section when the view has none. The sidebar
 * items show in the `RecordSidebar`'s summary.
 */
export const RecordMain = defineBlock<RecordFrameProps>('RecordMain', false)
/** The column beside the main one, which stays in view while the page scrolls. */
export const RecordSidebar = defineBlock<RecordFrameProps>('RecordSidebar', false)
/** The form's Save and Cancel, while the record is edited; on a phone they stay in the bar under the record. */
export const SaveControls = leaf<Record<string, never>>('SaveControls')
/** The record's actions the caller may use: Edit, Delete and the view's own, a menu on a phone. */
export const RecordActions = leaf<Record<string, never>>('RecordActions')
/** The Summary card of the sidebar items' fields, with the sidebar's maps and components in their places. */
export const RecordSummary = leaf<Record<string, never>>('RecordSummary')
/** When the record was created and last changed, but for what the Summary shows already. */
export const Timestamps = leaf<Record<string, never>>('Timestamps')
/** How many records of each resource point at this one, each linking to them. */
export const IncomingRecords = leaf<Record<string, never>>('IncomingRecords')

/** Every block that draws only in a record page, its root included. */
export const recordPageBlockTypes: ReadonlySet<string> = new Set(['RecordPage', 'RecordTitle', 'RecordNotices', 'RecordColumns', 'RecordMain', 'RecordSidebar', 'SaveControls', 'RecordActions', 'RecordSummary', 'Timestamps', 'IncomingRecords'])

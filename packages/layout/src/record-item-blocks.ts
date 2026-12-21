import type { CommentsSectionModel, ComposerSectionModel, GalleryModel, GroupModel, HistorySectionModel, MapSectionModel, RecordChartModel, RecordTrendModel, RelatedModel, SectionModel, ThreadSectionModel } from '@protobase/schema'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

// The record's items as blocks of a record page's `RecordMain`, each the `l.*` item of its name with the same options,
// fields named as text: `<RecordSection title="Issue" fields={['title', 'status']} />` is `l.section('Issue', [r.title,
// r.status])`. The view takes them out of the tree as its layout (`view.recordPage`), so they never reach a client.

type Item<M, Omitted extends keyof M = never> = Omit<M, 'kind' | Omitted>
type Holding = { children?: LayoutChildren }

/** `l.section`: a titled group of fields in the main column. */
export const RecordSection = defineBlock<Item<SectionModel>>('RecordSection', false)
/** `l.sidebar`: fields of the Summary card beside the main column. */
export const SidebarFields = defineBlock<{ fields: string[]; when?: SectionModel['when'] }>('SidebarFields', false)
/** `l.related`: the records of another resource that point at this one. */
export const Related = defineBlock<Item<RelatedModel>>('Related', false)
/** `l.group`: a heading over the sections and related records inside it. */
export const Group = defineBlock<Item<GroupModel, 'items'> & Holding>('Group', false)
/** The record's tabs, one strip on the read view and the form, the shown one in the address's `?tab=`. */
export const RecordTabs = defineBlock<Holding>('RecordTabs', false)
/** `l.tab`: one tab of a `RecordTabs`, holding main-column items. */
export const RecordTab = defineBlock<{ title: string } & Holding>('RecordTab', false)
/** `l.map`: a map with a pin at the record's position. */
export const RecordMap = defineBlock<Item<MapSectionModel>>('RecordMap', false)
/** `l.chart`: line graphs of numbers of the records that point at this one. */
export const RecordChart = defineBlock<Item<RecordChartModel>>('RecordChart', false)
/** `l.trend`: the records that point at this one over time. */
export const RecordTrend = defineBlock<Item<RecordTrendModel>>('RecordTrend', false)
/** `l.gallery`: the record's photos as tiles. */
export const Gallery = defineBlock<Item<GalleryModel>>('Gallery', false)
/** `l.history`: the record's changes, newest first. */
export const History = defineBlock<Partial<Item<HistorySectionModel>>>('History', false)
/** `l.comments`: the record's comments, with a box to write one. */
export const Comments = defineBlock<Partial<Item<CommentsSectionModel>>>('Comments', false)
/** `l.thread`: the record's conversation. */
export const RecordThread = defineBlock<Item<ThreadSectionModel>>('RecordThread', false)
/** `l.composer`: a box that sends a message about the record. */
export const RecordComposer = defineBlock<Item<ComposerSectionModel>>('RecordComposer', false)
/** `l.blocks`: its one child, a tree of layout blocks that reads the record as `@root`. */
export const RecordBlocks = defineBlock<{ when?: SectionModel['when'] } & Holding>('RecordBlocks', false)

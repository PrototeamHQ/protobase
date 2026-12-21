import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutNode } from './node'
import type { FieldItemsInput, RecordRepeaterInput, LinkedRecordsInput, LinkedRecordInput, RelatedListInput } from './typed/inputs'
import type { ResourceName } from './typed/types'

export type * from './list-block-props'

const builtIn = <P>(name: string) => defineBlock<P & Styled>(name, false)

// A block whose props name a resource: its type follows the `reference` it is given, so its fields and sort autocomplete
const typed = <B>(name: string) => builtIn<any>(name) as unknown as B & { readonly blockName: string; readonly custom: boolean }

export const RelatedList = typed<<R extends ResourceName>(props: RelatedListInput<R>) => LayoutNode>('RelatedList')
export const LinkedRecords = typed<<R extends ResourceName>(props: LinkedRecordsInput<R>) => LayoutNode>('LinkedRecords')
export const FieldItems = builtIn<FieldItemsInput>('FieldItems')
export const RecordRepeater = typed<<R extends string = string>(props: RecordRepeaterInput<R>) => LayoutNode>('RecordRepeater')
export const LinkedRecord = typed<<R extends ResourceName>(props: LinkedRecordInput<R>) => LayoutNode>('LinkedRecord')

/** The blocks that put a list in context, which a `RecordRepeater` or a `Table` without `resource` draws. */
export const listContexts = ['RelatedList', 'LinkedRecords', 'FieldItems']

/**
 * A `RelatedList`'s `source` when it names none: the `id` of the record nearest around it, as react-admin reads
 * its record context, never one further out.
 */
export const defaultSource = 'this.id'

/** react-admin's page size of a `RelatedList`. */
export const defaultPerPage = 25

/**
 * The most records a list block reads, the API's largest page; also a `LinkedRecords`'s default, where
 * react-admin's is 1000.
 */
export const maxPerPage = 500

/** react-admin's default order of a list block, `{ field: 'id', order: 'DESC' }`: the key, descending. */
export const defaultSort = (key: string) => `${key} desc`

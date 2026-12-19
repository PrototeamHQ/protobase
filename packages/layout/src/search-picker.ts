import type { AppAddress } from '@protobase/schema'
import { defineBlock } from './create-node'

/**
 * A searchable list of the records of `resource` that `filter` finds, to pick one from, such as in a focus page's
 * panel: each a link to `to`, its `{{field}}` slots filled from the record, the record's own page when omitted. The
 * record whose page it is on is marked as the current one.
 */
export type SearchPickerProps = {
  resource: string
  filter?: string
  sort?: string
  /** How many records it lists at most; 50 when omitted. */
  limit?: number
  /** The field each record shows as its name. */
  label: string
  /** The field shown under the name, such as a status. */
  detail?: string
  /** The search box's accessible name; "Search" when omitted. */
  search?: string
  to?: AppAddress
}

/** As it is written: its order a list of fields, each with asc or desc if it likes, stored as one order. */
export type SearchPickerInput = Omit<SearchPickerProps, 'sort'> & { sort?: string[] }

export const SearchPicker = defineBlock<SearchPickerInput>('SearchPicker', false)

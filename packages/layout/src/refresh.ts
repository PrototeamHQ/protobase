import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

/**
 * Its children, read again every `every` seconds while `when` holds, such as `status = 'building'`, and the browser tab
 * is in view: the reads of the blocks inside it and the record around it, so a page follows a change the server makes
 * without pushing it. Without `when`, for as long as it is shown.
 */
export type RefreshProps = Styled & {
  every: number
  when?: string
  /**
   * Stops it once this condition holds on what it read, such as `@data.billing.subscribed = true` inside the function
   * read it reads again: only an answer read after it started counts; with it, or with `times`, `when` only starts it, and it goes on once `when` stops holding.
   */
  until?: string
  /** Reads again at most this many times, then stops, showing `ranOut` when `until` never held. */
  times?: number
  /** What shows once it read `times` times and `until` never held, such as a line to reload later. */
  ranOut?: LayoutChildren
  children?: LayoutChildren
}

export const Refresh = defineBlock<RefreshProps>('Refresh', false)

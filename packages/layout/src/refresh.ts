import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

/**
 * Its children, read again every `every` seconds while `when` holds, such as `status = 'building'`, and the browser tab
 * is in view: the reads of the blocks inside it and the record around it, so a page follows a change the server makes
 * without pushing it. Without `when`, for as long as it is shown.
 */
export type RefreshProps = Styled & { every: number; when?: string; children?: LayoutChildren }

export const Refresh = defineBlock<RefreshProps>('Refresh', false)

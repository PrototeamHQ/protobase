import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

/**
 * The `Action`s inside it, as one part: a run of one holds every other button of it, `hold` `answered` from its first
 * answer on, such as Merge and Cancel of one pull request, or `running` only while it runs, such as approvals; and
 * what one says neither of itself, its failure or that it ran, shows in one line the part shares, under it, or with
 * `line` `top` above it, such as over every card of a page.
 */
export type ActionGroupProps = Styled & { hold?: 'running' | 'answered'; line?: 'top' | 'bottom'; children?: LayoutChildren }

export const ActionGroup = defineBlock<ActionGroupProps>('ActionGroup', false)

import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

/**
 * The `Action`s inside it, as one part: a run of one holds every other button of it, `hold` `answered` from its first
 * answer on, such as Merge and Cancel of one pull request, `running` only while it runs, such as approvals, or `none`
 * none at all, such as a Try again that stays pressable or a refusal line under buttons that each run alone; and
 * what one says neither of itself, its failure or that it ran, shows in one line the part shares, under it, or with
 * `line` `top` above it, such as over every card of a page, or with `line` `replace` a failure in place of all it holds,
 * such as Try again's refusal, its success under it. A `quiet` flow's success says nothing there.
 */
export type ActionGroupProps = Styled & {
  hold?: 'running' | 'answered' | 'none'
  line?: 'top' | 'bottom' | 'replace'
  /** Tailwind classes for the line in place of its own look, small and red for a failure, such as `text-[13px]` for one plain look. */
  lineClassName?: string
  children?: LayoutChildren
}

export const ActionGroup = defineBlock<ActionGroupProps>('ActionGroup', false)

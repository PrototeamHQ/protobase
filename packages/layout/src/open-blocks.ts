import type { Styled } from './block-props'
import { defineBlock } from './create-node'

/**
 * A link-styled button that opens the part of the page `@open.<name>` shows, such as "Change address" over the form that
 * changes it: `<Show when="@open.address">` draws the form, `<Show when="NOT @open.address">` the link and what it changes.
 * It says to a screen reader whether its part is open; with `expanded: false` it is a plain button that says nothing of
 * it, for one that gives way to the part it opens.
 */
export type OpenProps = Styled & { name: string; label: string; expanded?: boolean }

/** A button that closes the page's `Open` of `name` again, such as Cancel beside a form's Save. */
export type CloseProps = Styled & { name: string; label: string }

export const Open = defineBlock<OpenProps>('Open', false)
export const Close = defineBlock<CloseProps>('Close', false)

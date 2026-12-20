import type { Styled } from './block-props'
import { defineBlock } from './create-node'

/**
 * A link-styled button that opens the part of the page `@open.<name>` shows, such as "Change address" over the form that
 * changes it: `<Show when="@open.address">` draws the form, `<Show when="NOT @open.address">` the link and what it changes.
 */
export type OpenProps = Styled & { name: string; label: string }

/** A button that closes the page's `Open` of `name` again, such as Cancel beside a form's Save. */
export type CloseProps = Styled & { name: string; label: string }

export const Open = defineBlock<OpenProps>('Open', false)
export const Close = defineBlock<CloseProps>('Close', false)

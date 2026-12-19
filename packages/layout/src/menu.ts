import type { ButtonVariant, Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren, LayoutNode } from './node'

/**
 * A button labelled `label` that opens a list of its children, each a `Link` or an `Action`, beside it, or in a sheet
 * that rises from the bottom on a phone. Its `variant` is the button's look, secondary by default.
 */
export type MenuProps = Styled & { label: string | LayoutNode; variant?: ButtonVariant; children?: LayoutChildren }

export const Menu = defineBlock<MenuProps>('Menu', false)

/** The blocks a `Menu` holds as its items. */
export const menuItemTypes: ReadonlySet<string> = new Set(['Link', 'Action'])

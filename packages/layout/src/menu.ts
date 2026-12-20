import type { ButtonVariant, Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren, LayoutNode } from './node'

/**
 * A button labelled `label` that opens a list of its children, each a `Link` or an `Action`, parted by `MenuDivider`s,
 * beside it, or in a sheet that rises from the bottom on a phone. Its `variant` is the button's look, secondary by
 * default; `chevron` `false` draws its button without the chevron after its label, and `sheet` `false` opens it beside
 * its button on a phone too, such as a short menu of two links.
 */
export type MenuProps = Styled & { label: string | LayoutNode; variant?: ButtonVariant; chevron?: boolean; sheet?: boolean; children?: LayoutChildren }

export const Menu = defineBlock<MenuProps>('Menu', false)

/** A line across a `Menu`'s list that parts its items into groups, such as the apps from their settings. Takes no props but `className`. */
export const MenuDivider = defineBlock<Styled>('MenuDivider', false)

/** The blocks a `Menu` holds as its items, and the lines that part them. */
export const menuItemTypes: ReadonlySet<string> = new Set(['Link', 'Action', 'MenuDivider'])

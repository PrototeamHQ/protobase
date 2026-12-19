import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutNode } from './node'

/**
 * A secret of the record around it behind a button: its sensitive `field`, or a computed `reveal` of its resource
 * (`.reveals()`), asked for only when the button is pressed, once per press, each reveal audited, and after the person
 * confirms it's them where it needs a recent strong sign-in. It then shows with Copy and Hide, and is kept nowhere.
 * `label` is the button's text.
 */
export type RevealProps = Styled & { label?: string | LayoutNode } & ({ field: string; reveal?: never } | { reveal: string; field?: never })

export const Reveal = defineBlock<RevealProps>('Reveal', false)

/** The name a `Reveal` asks the server for: its field's, or its computed reveal's. */
export const revealedName = (props: Record<string, unknown>) => String(props.field ?? props.reveal)

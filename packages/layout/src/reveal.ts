import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren, LayoutNode } from './node'
import type { StepUpWords } from './step-up'

/**
 * A secret of the record around it behind a button: its sensitive `field`, or a computed `reveal` of its resource
 * (`.reveals()`), asked for only when the button is pressed, once per press, each reveal audited, and after the person
 * confirms it's them where it needs a recent strong sign-in. It then shows with Copy and Hide, and is kept nowhere.
 * `label` is the button's text; `masked` what it shows while hidden, its `{{…}}` filled from the record, such as
 * `sb_secret_••••`, in place of a row of dots, or `''` for the button alone. Its children show with the secret, between
 * it and Hide, such as a hint on where it goes. Once it showed the secret the page reads again, its function reads
 * too, so a line of when it was last revealed reads the reveal it audited.
 */
export type RevealProps = Styled & {
  label?: string | LayoutNode
  masked?: string
  /** Its button's text while it asks the server, such as "Revealing". */
  busy?: string
  /** The app's words for the confirmation it asks for when the server wants a recent strong sign-in, as a `StepUp`'s. */
  stepUp?: { title?: string; why?: string; words?: StepUpWords; look?: 'line'; resend?: 'first'; byEmail?: false | 'always' }
  /** The shown secret's Copy button in the app's words: its text, its text once copied, and where the browser refuses the clipboard, such as "Select it to copy". */
  copy?: { label?: string; copied?: string; refused?: string }
  /** Its Hide button's text, such as "Hide". */
  hide?: string
  /** `line`: a refusal shows as the server's words alone, in red, in place of a box under "Could not show". */
  failure?: 'line'
  children?: LayoutChildren
} & ({ field: string; reveal?: never } | { reveal: string; field?: never })

export const Reveal = defineBlock<RevealProps>('Reveal', false)

/** The name a `Reveal` asks the server for: its field's, or its computed reveal's. */
export const revealedName = (props: Record<string, unknown>) => String(props.field ?? props.reveal)

import type { Styled } from './block-props'
import type { ButtonVariant } from './block-props'
import { defineBlock } from './create-node'
import type { InlineFieldProps } from './inline-fields'
import type { LayoutNode } from './node'

// Text to copy: a field's value in full, in a code font, or a button that copies a field or a text.

/** A text field of the record around it in full, in a code font that wraps its long lines, with a button that copies it. */
export type CodeBlockProps = InlineFieldProps

/**
 * A button that copies a value: the field `source` of the record around it, or the text `value`, its `{{path}}` slots
 * filled where it draws, such as an answer a `FunctionData` read. `label` is the button's text, Copy by default.
 */
/**
 * `label` is its text, Copy by default; `name` what a screen reader calls it, longer than what it shows, such as "Copy
 * the message"; `variant` its look, secondary by default, such as `ghost` for a button beside a text.
 */
export type CopyButtonProps = Styled & {
  label?: string | LayoutNode
  name?: string
  variant?: ButtonVariant
  /** Its text for a moment once it copied, Copied by default. */
  copied?: string
  /** Its text where the browser refuses the clipboard, such as "Select it to copy" beside a value already shown, in place of showing the value to select. */
  refused?: string
} & ({ source: string; value?: never } | { value: string; source?: never })

export const CodeBlock = defineBlock<CodeBlockProps>('CodeBlock', false)
export const CopyButton = defineBlock<CopyButtonProps>('CopyButton', false)

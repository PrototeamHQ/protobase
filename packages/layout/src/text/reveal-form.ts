import { escapeMarkdown, strong } from './markdown'
import type { TextForm } from './text-form'

// A secret is shown only to who presses its button, after they confirm it's them where it needs it, and each reveal is
// audited: a text never holds it, so a `Reveal` reads as its label, or the name of what it reveals.
const Reveal: TextForm = ({ node, options }) => {
  const { label, field, reveal } = node.props
  const name = typeof field === 'string' ? (options.fields?.[field]?.label ?? field) : String(reveal)
  return strong(escapeMarkdown(typeof label === 'string' ? label : name))
}

export const revealForms: Record<string, TextForm> = { Reveal }

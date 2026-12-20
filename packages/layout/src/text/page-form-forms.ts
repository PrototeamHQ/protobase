import { blocks, escapeMarkdown, heading } from './markdown'
import type { TextForm } from './text-form'
import { countedText } from '../counted-text'

// A page's form reads as what it asks, then its button in bold; what it shows once sent reads under its title after.

const shown = (value: unknown) => (typeof value === 'string' ? escapeMarkdown(value) : '')

const Form: TextForm = ({ node, children }) => blocks([...children, `**${shown(countedText(node.props.submit as Parameters<typeof countedText>[0], 1))}**`])

const Answered: TextForm = ({ node, children }) => blocks([heading(3, shown(node.props.title) || 'Once sent'), ...children])

export const pageFormForms: Record<string, TextForm> = { Form, Answered }

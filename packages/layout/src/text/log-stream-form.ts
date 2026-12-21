import { escapeMarkdown, strong } from './markdown'
import type { TextForm } from './text-form'

// A log is tailed live from a function, which a text does not call: a `LogStream` reads as its title alone, and a
// `Refresh` as what it holds, read once.
const LogStream: TextForm = ({ node }) => strong(typeof node.props.title === 'string' ? escapeMarkdown(node.props.title) : '')

export const logStreamForms: Record<string, TextForm> = { LogStream }

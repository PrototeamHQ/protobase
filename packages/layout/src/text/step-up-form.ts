import { strong } from './markdown'
import { childrenText, type TextForm } from './text-form'

// A text acts on nothing, so a `StepUp` reads as what it holds, under the line that says it asks to confirm first.
const StepUp: TextForm = (context) => {
  const minutes = typeof context.node.props.minutes === 'number' ? context.node.props.minutes : 15
  return [strong(`Confirm it's you first: what follows needs a sign-in in the last ${minutes} minutes.`), childrenText(context)].filter((part) => part !== '').join('\n\n')
}

export const stepUpForms: Record<string, TextForm> = { StepUp }

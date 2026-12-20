import { useLayoutEffect } from 'react'
import { ErrorBanner } from '../error-banner'
import { useAppTexts } from '../pages/app-texts'
import type { BlockProps } from '../pages/blocks/block-props'
import { errorText } from './form-errors'
import { useFlowForm } from './flow-form'

/** The errors of the dialog's form that no drawn input claims, in the app's words; nothing while there are none. */
export const FormErrors = ({ className }: { className?: string }) => {
  const form = useFlowForm()
  const texts = useAppTexts()
  const rest = form?.errors.rest ?? []
  if (rest.length === 0) return null
  // A failure that is no API problem, such as a lost connection, is worded by the banner itself
  const failure = rest.find((error) => error.failure !== undefined)
  const title = form?.errorTitle
  return <div className={className}>{failure ? <ErrorBanner error={failure.failure} {...(title !== undefined && { title })} /> : <ErrorBanner messages={rest.map((error) => errorText(error, texts))} {...(title !== undefined && { title })} />}</div>
}

/** An `<Errors />` block: where the dialog's form shows the errors no input claims, in place of its first child. */
export const ErrorsBlock = ({ className }: BlockProps) => {
  const form = useFlowForm()
  const place = form?.placeErrors
  useLayoutEffect(() => place?.(), [place])
  return <FormErrors className={className} />
}

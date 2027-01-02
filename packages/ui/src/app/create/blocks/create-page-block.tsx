import { countedText, type CreatePageProps } from '@protobase/layout'
import { ErrorBanner } from '../../error-banner'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { FormFields } from '../form'
import { CreateFormFrame } from '../create-record-form'
import { useCreateSession } from '../create-session'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * The create form's frame around its tree: "New <thing>", Create and Cancel, a failure that belongs to no field, and
 * why the defaults were not read, when they were not. The page at `/<resource>/new` owns what they do, so it draws
 * nowhere else. A form template's page draws the frame itself.
 */
export const CreatePageBlock = ({ node, children }: BlockProps) => {
  const session = useCreateSession()
  if (!session) return <Problem>{text('outsideCreate', { type: 'CreatePage' })}</Problem>
  const { title, submit, errorTitle, cancel } = propsOf<CreatePageProps>(node)
  const fields = <FormFields>{children}</FormFields>
  if (session.framed === false) return fields
  const { resource: _resource, step: _step, stepPath: _stepPath, framed: _framed, defaultsFailure, count, onCancel, opened: _opened, ...frame } = session
  // The button says how many it makes, when it says it for one and for several
  const button = countedText(submit, count?.value ?? 1)
  return (
    <CreateFormFrame
      {...frame}
      {...(cancel !== false && { onCancel })}
      {...(shown(title) !== undefined && { title: shown(title) })}
      {...(button !== undefined && { submit: button })}
      {...(shown(errorTitle) !== undefined && { errorTitle: shown(errorTitle) })}
    >
      {defaultsFailure !== undefined && (
        <div className="py-4">
          <ErrorBanner title={text('defaultsNotRead')} error={defaultsFailure} />
        </div>
      )}
      {fields}
    </CreateFormFrame>
  )
}

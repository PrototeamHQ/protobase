import type { CreatePageProps } from '@protobase/layout'
import { ErrorBanner } from '../../error-banner'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { CreateFormFrame } from '../create-record-form'
import { useCreateSession } from '../create-session'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * The create form's frame around its tree: "New <thing>", Create and Cancel, a failure that belongs to no field, and
 * why the defaults were not read, when they were not. The page at `/<resource>/new` owns what they do, so it draws
 * nowhere else.
 */
export const CreatePageBlock = ({ node, children }: BlockProps) => {
  const session = useCreateSession()
  if (!session) return <Problem>{text('outsideCreate', { type: 'CreatePage' })}</Problem>
  const { title, submit } = propsOf<CreatePageProps>(node)
  const { resource: _resource, values: _values, defaultsFailure, count: _count, ...frame } = session
  return (
    <CreateFormFrame {...frame} {...(shown(title) !== undefined && { title: shown(title) })} {...(shown(submit) !== undefined && { submit: shown(submit) })}>
      {defaultsFailure !== undefined && (
        <div className="py-4">
          <ErrorBanner title={text('defaultsNotRead')} error={defaultsFailure} />
        </div>
      )}
      {children}
    </CreateFormFrame>
  )
}

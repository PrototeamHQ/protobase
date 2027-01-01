import { useMemo, useState } from 'react'
import { walkTree, type LayoutNode } from '@protobase/layout'
import type { PublicForm } from '@protobase/client'
import { formPath } from '@protobase/schema'
import { Button } from '../primitives/button'
import { CreateSessionProvider, type CreateSession } from '../app/create/create-session'
import { fieldClears, HiddenFields } from '../app/create/hidden-fields'
import { RecordFormProvider } from '../app/create/record-form'
import { useCreateForm } from '../app/create/use-create-form'
import { ErrorBanner } from '../app/error-banner'
import { fieldErrors } from '../app/field-errors'
import { RenderNode } from '../app/pages/render-node'
import { text } from './messages'

export type FormRendererProps = {
  form: PublicForm
  /** The step shown, of a form in steps. */
  step?: string
  /** Sends the answers, by field; rejects with what the server refused. */
  send: (values: Record<string, unknown>) => Promise<void>
  /** The form was sent. */
  onSent: () => void
}

// The last step of a form in steps, the only one with Send, so nobody sends the form past questions they have not seen
const lastStep = (tree: LayoutNode) => {
  const names: string[] = []
  walkTree(tree, (node) => void (!node.custom && node.type === 'Step' && names.push(String(node.props.name))))
  return names.at(-1)
}

/**
 * A form template, filled in: its tree drawn by the create form's own engine, so every block, condition and field editor
 * of a create page works in it, and Send below, on the last step of a form in steps. Sits in a `FormMeta`.
 */
export const FormRenderer = ({ form: template, step, send, onSent }: FormRendererProps) => {
  const tree = template.view.createPage as LayoutNode
  const clears = useMemo(() => fieldClears(tree), [tree])
  const last = useMemo(() => lastStep(tree), [tree])
  const sends = last === undefined || step === last
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [failure, setFailure] = useState<unknown>()
  const form = useCreateForm({
    resource: template.resource.name,
    fields: template.fields,
    clears,
    hidden,
    feedback: 'button',
    onCreated: () => undefined,
    send: async (values) => {
      setFailure(undefined)
      const error: unknown = await send(values).then(onSent, (error: unknown) => error)
      if (error === undefined) return
      // A field's problem shows under it; anything else, such as too many submissions or a failed check, above Send
      if (Object.keys(fieldErrors(error)).length > 0) throw error
      setFailure(error)
    },
  })
  const session: CreateSession = {
    framed: false,
    resource: template.resource.name,
    ...(step !== undefined && { step }),
    stepPath: (name) => formPath({ name: template.name, ...(name !== undefined && { step: name }) }),
    noun: '',
    collection: '',
    saving: form.saving,
    onSubmit: () => void form.submit(),
  }
  return (
    <form
      ref={form.ref}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (sends) void form.submit()
      }}
    >
      <CreateSessionProvider value={session}>
        <RecordFormProvider value={form.form}>
          <HiddenFields tree={tree} onHidden={setHidden} />
          <RenderNode node={tree} />
        </RecordFormProvider>
      </CreateSessionProvider>
      {failure !== undefined && <ErrorBanner title={text('notSent')} error={failure} />}
      {sends && (
        <Button variant="primary" type="submit" loading={form.saving} className="min-h-10 max-sm:min-h-11">
          {text('send')}
        </Button>
      )}
    </form>
  )
}

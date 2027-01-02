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
import { RenderNode } from '../app/pages/render-node'
import { formFailure } from './form-failure'
import { formTree } from './form-tree'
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

// The steps of a form in steps. Only the last has Send, so nobody sends the form past questions they have not seen
const stepNames = (tree: LayoutNode) => {
  const names: string[] = []
  walkTree(tree, (node) => void (!node.custom && node.type === 'Step' && names.push(String(node.props.name))))
  return names
}

/**
 * A form template, filled in: its tree drawn by the create form's own engine, so every block, condition and field editor
 * of a create page works in it, and Send below, on the last step of a form in steps. Sits in a `FormMeta`.
 */
export const FormRenderer = ({ form: template, step, send, onSent }: FormRendererProps) => {
  const tree = useMemo(() => formTree(template), [template])
  const clears = useMemo(() => fieldClears(tree), [tree])
  const steps = useMemo(() => stepNames(tree), [tree])
  // A form without steps may be opened with one, by a link from when it had them
  const sends = steps.length === 0 || (step ?? steps[0]) === steps.at(-1)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [failure, setFailure] = useState<ReturnType<typeof formFailure>['above']>()
  const form = useCreateForm({
    resource: template.resource.name,
    fields: template.fields,
    clears,
    hidden,
    feedback: 'button',
    onCreated: () => undefined,
    send: async (values) => {
      try {
        await send(values)
      } catch (error) {
        // A shown field's problem shows under it; anything else, such as too many submissions or a hidden field's, above Send
        const { underFields, above } = formFailure(error, (name) => template.fields.includes(name) && !hidden.has(name))
        setFailure(above)
        if (underFields) throw error
        return
      }
      onSent()
    },
  })
  const session: CreateSession = {
    framed: false,
    resource: template.resource.name,
    ...(step !== undefined && { step }),
    stepPath: (name) => formPath({ name: template.name, ...(template.about && { about: template.about }), ...(name !== undefined && { step: name }) }),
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
        if (!sends) return
        setFailure(undefined)
        void form.submit()
      }}
    >
      <CreateSessionProvider value={session}>
        <RecordFormProvider value={form.form}>
          <HiddenFields tree={tree} onHidden={setHidden} />
          <RenderNode node={tree} />
        </RecordFormProvider>
      </CreateSessionProvider>
      {failure && <ErrorBanner title={text('notSent')} {...failure} />}
      {sends && (
        <Button variant="primary" type="submit" loading={form.saving} className="min-h-10 max-sm:min-h-11">
          {text('send')}
        </Button>
      )}
    </form>
  )
}

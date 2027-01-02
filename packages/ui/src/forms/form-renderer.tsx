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
import { shownAnswers } from './shown-answers'

export type FormRendererProps = {
  form: PublicForm
  /** The step shown, of a form in steps. */
  step?: string
  /** Sends the answers, by field, or saves them `unfinished`; rejects with what the server refused. */
  send: (values: Record<string, unknown>, options: { unfinished: boolean }) => Promise<void>
  /** The form was sent, or saved unfinished. */
  onSent: (options: { unfinished: boolean }) => void
}

// The steps of a form in steps. Only the last has Send, so nobody sends the form past questions they have not seen
const stepNames = (tree: LayoutNode) => {
  const names: string[] = []
  walkTree(tree, (node) => void (!node.custom && node.type === 'Step' && names.push(String(node.props.name))))
  return names
}

/**
 * A form template, filled in: its tree drawn by the create form's own engine, so every block, condition and field editor
 * of a create page works in it, and Send below, on the last step of a form in steps, beside Finish later on a form that
 * may be saved unfinished. One filled in before opens with its answers. Sits in a `FormMeta`.
 */
export const FormRenderer = ({ form: template, step, send, onSent }: FormRendererProps) => {
  const tree = useMemo(() => formTree(template), [template])
  const clears = useMemo(() => fieldClears(tree), [tree])
  const steps = useMemo(() => stepNames(tree), [tree])
  // A form without steps may be opened with one, by a link from when it had them
  const sends = steps.length === 0 || (step ?? steps[0]) === steps.at(-1)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState<'sent' | 'unfinished'>('sent')
  const changes = template.submission !== undefined && !template.submission.draft
  const [failure, setFailure] = useState<ReturnType<typeof formFailure>['above']>()
  const form = useCreateForm({
    resource: template.resource.name,
    fields: template.fields,
    clears,
    hidden,
    feedback: 'button',
    onCreated: () => undefined,
    ...(template.submission && { answers: template.submission.answers }),
    send: async (values, options) => {
      const shown = template.answersByQuestion ? Object.fromEntries(Object.entries(values).filter(([name]) => !hidden.has(name))) : values
      try {
        await send(shown, options)
      } catch (error) {
        // A shown field's problem shows under it; anything else, such as too many submissions or a hidden field's, above Send
        const { underFields, above } = formFailure(error, (name) => template.fields.includes(name) && !hidden.has(name))
        setFailure(above)
        if (underFields) throw error
        return
      }
      onSent(options)
    },
  })
  const shownOf = useMemo(() => (template.answersByQuestion ? shownAnswers(tree) : undefined), [template.answersByQuestion, tree])
  const values = useMemo(() => (shownOf ? shownOf(form.form.values) : form.form.values), [shownOf, form.form.values])
  const has = form.form.state && Object.fromEntries(Object.entries(form.form.state.has).map(([name, answered]) => [name, answered && Object.hasOwn(values, name)]))
  const session: CreateSession = {
    framed: false,
    resource: template.resource.name,
    ...(step !== undefined && { step }),
    // A filled-in form is opened by its key alone, which another step keeps, so its answers stay
    stepPath: (name) => formPath({ name: template.name, ...(template.submission ? { submission: template.submission.key } : template.about && { about: template.about }), ...(name !== undefined && { step: name }) }),
    noun: '',
    collection: '',
    saving: form.saving,
    onSubmit: () => void form.submit(),
  }
  const press = (as: 'sent' | 'unfinished') => {
    setFailure(undefined)
    setSaving(as)
    void form.submit({}, { unfinished: as === 'unfinished' })
  }
  return (
    <form
      ref={form.ref}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!sends) return
        press('sent')
      }}
    >
      <CreateSessionProvider value={session}>
        <RecordFormProvider value={{ ...form.form, values, ...(form.form.state && has && { state: { ...form.form.state, has } }) }}>
          <HiddenFields tree={tree} onHidden={setHidden} />
          <RenderNode node={tree} />
        </RecordFormProvider>
      </CreateSessionProvider>
      {failure && <ErrorBanner title={text(changes || saving === 'unfinished' ? 'notSaved' : 'notSent')} {...failure} />}
      {sends && (
        <Button variant="primary" type="submit" loading={form.saving && saving === 'sent'} disabled={form.saving} className="min-h-10 max-sm:min-h-11">
          {text(changes ? 'save' : 'send')}
        </Button>
      )}
      {template.drafts && (
        <Button type="button" loading={form.saving && saving === 'unfinished'} disabled={form.saving} className="min-h-10 max-sm:min-h-11" onClick={() => press('unfinished')}>
          {text('finishLater')}
        </Button>
      )}
    </form>
  )
}

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { isApiError, type PublicForm } from '@protobase/client'
import { AuthLayout } from '../auth/auth-layout'
import { useClient } from '../data/api-provider'
import { keys } from '../data/query-keys'
import { humanize } from '../live/naming'
import { Spinner } from '../primitives/spinner'
import { useDocumentTitle } from '../app/document-title'
import { Notice } from '../app/meta-gate'
import { text as metaText } from '../app/meta-gate-messages'
import { ToastProvider } from '../toasts'
import { FormMeta } from './form-meta'
import { FormRenderer } from './form-renderer'
import { text } from './messages'
import { proveHuman } from './prove-human'

/**
 * `/-/forms/<name>`: a form template's page, for anyone, signed in or not. It sends with a bot check its browser solves, and
 * then shows the form's thanks in its place.
 */
export const PublicFormPage = ({ name, step }: { name: string; step?: string }) => {
  const client = useClient()
  const form = useQuery({ queryKey: keys.publicForm(name), queryFn: () => client.form(name) })
  if (form.isPending) {
    return (
      <div className="flex h-full min-h-48 items-center justify-center gap-2 text-muted-foreground">
        <Spinner /> {text('loading')}
      </div>
    )
  }
  if (form.error) {
    if (isApiError(form.error) && form.error.status === 404) return <Notice title={text('notFound')}>{text('noForm')}</Notice>
    return <Notice title={metaText('cannotReach')}>{isApiError(form.error) ? form.error.message : metaText('noAnswer')}</Notice>
  }
  return <LoadedForm form={form.data} {...(step !== undefined && { step })} />
}

const LoadedForm = ({ form, step }: { form: PublicForm; step?: string }) => {
  const client = useClient()
  const title = form.title ?? form.view.names?.singular ?? humanize(form.resource.name)
  useDocumentTitle(title)
  const [sent, setSent] = useState(false)
  return (
    <AuthLayout title={title} size="md">
      {sent ? (
        <p role="status" className="rounded-md bg-success-soft px-3 py-2 text-body font-medium text-success-text">
          {form.thanks}
        </p>
      ) : (
        <ToastProvider>
          <FormMeta form={form}>
            <FormRenderer form={form} {...(step !== undefined && { step })} send={async (values) => client.submitForm(form.name, values, await proveHuman(client, form.name))} onSent={() => setSent(true)} />
          </FormMeta>
        </ToastProvider>
      )}
    </AuthLayout>
  )
}

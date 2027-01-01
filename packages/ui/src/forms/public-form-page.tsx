import { useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { isApiError, type Client, type PublicForm } from '@protobase/client'
import { walkTree, type LayoutNode } from '@protobase/layout'
import { AuthLayout } from '../auth/auth-layout'
import { useSignInAddress } from '../auth/use-sign-in-address'
import { useAuth } from '../auth/auth-provider'
import { ApiProvider, ClientProvider, useClient, type ApiProviderProps } from '../data/api-provider'
import { keys } from '../data/query-keys'
import { humanize } from '../live/naming'
import { buttonClass } from '../primitives/button'
import { RouteLink } from '../primitives/route-link'
import { Spinner } from '../primitives/spinner'
import { useDocumentTitle } from '../app/document-title'
import { Notice } from '../app/meta-gate'
import { text as metaText } from '../app/meta-gate-messages'
import { ToastProvider } from '../toasts'
import { FormMeta } from './form-meta'
import { FormRenderer } from './form-renderer'
import { text } from './messages'
import { proveHuman } from './prove-human'

type FormPageProps = { name: string; step?: string }

const Opening = () => (
  <div className="flex h-full min-h-48 items-center justify-center gap-2 text-muted-foreground">
    <Spinner /> {text('loading')}
  </div>
)

// Opens the form with the client around it; `unauthenticated` shows in its place when that client may not
const OpenForm = ({ name, step, unauthenticated }: FormPageProps & { unauthenticated: ReactNode }) => {
  const client = useClient()
  // Read once: a form read again under what is filled in, back from the camera or online, could ask other questions
  const form = useQuery({ queryKey: keys.publicForm(name), queryFn: () => client.form(name), staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false })
  if (form.isPending) return <Opening />
  if (form.error) {
    if (isApiError(form.error) && form.error.status === 404) return <Notice title={text('notFound')}>{text('noForm')}</Notice>
    if (isApiError(form.error) && form.error.status === 401) return unauthenticated
    return <Notice title={metaText('cannotReach')}>{isApiError(form.error) ? form.error.message : metaText('noAnswer')}</Notice>
  }
  return <LoadedForm form={form.data} {...(step !== undefined && { step })} />
}

/**
 * `/-/forms/<name>`: a form's page. A public one is for anyone, signed in or not: it opens without a token and sends with
 * a bot check its browser solves. One for people who sign in opens, from `api`, as the person signed in, and asks a visitor
 * to sign in. Once sent, its thanks show in its place.
 */
export const PublicFormPage = ({ api, ...page }: FormPageProps & { api: Pick<ApiProviderProps, 'baseUrl' | 'client'> }) => (
  <ApiProvider {...api}>
    <OpenForm {...page} unauthenticated={<AsSignedIn api={api} {...page} />} />
  </ApiProvider>
)

const AsSignedIn = ({ api, ...page }: FormPageProps & { api: Pick<ApiProviderProps, 'baseUrl' | 'client'> }) => {
  const { state, session, markSignedOut } = useAuth()
  if (state.kind === 'loading') return <Opening />
  if (state.kind !== 'signed-in') return <SignInFirst />
  return (
    <ApiProvider {...api} token={session.token} onUnauthenticated={markSignedOut}>
      <OpenForm {...page} unauthenticated={<SignInFirst />} />
    </ApiProvider>
  )
}

const SignInFirst = () => {
  const signIn = useSignInAddress().link()
  return (
    <AuthLayout title={text('signInFirst')}>
      <RouteLink to={signIn} className={buttonClass({ variant: 'primary' })}>
        {text('signIn')}
      </RouteLink>
    </AuthLayout>
  )
}

// A form with fields on a picture gets the width they need to sit on it
const holdsPicture = ({ view }: PublicForm) => {
  let found = false
  walkTree(view.createPage as LayoutNode, (node) => void (!node.custom && node.type === 'ImageOverlay' && (found = true)))
  return found
}

const LoadedForm = ({ form, step }: { form: PublicForm; step?: string }) => {
  const client = useClient()
  const title = form.title ?? form.view.names?.singular ?? humanize(form.resource.name)
  useDocumentTitle(title)
  const [sent, setSent] = useState(false)
  const send = async (values: Record<string, unknown>) =>
    client.submitForm(form.name, values, form.access === 'public' ? await proveHuman(client, form.name) : undefined, form.version)
  // A file answer is uploaded to the form, which need not be a resource of the app
  const formClient = useMemo((): Client => ({
    ...client,
    upload: (_, question, file, options) => client.uploadToForm(form.name, question, file, { ...options, ...(form.version !== undefined && { version: form.version }) }),
  }), [client, form])
  return (
    <AuthLayout title={title} size={holdsPicture(form) ? 'lg' : 'md'}>
      {sent ? (
        <p role="status" className="rounded-md bg-success-soft px-3 py-2 text-body font-medium text-success-text">
          {form.thanks}
        </p>
      ) : (
        <ToastProvider>
          <ClientProvider client={formClient} resourceClient={() => undefined}>
            <FormMeta form={form}>
              <FormRenderer form={form} {...(step !== undefined && { step })} send={send} onSent={() => setSent(true)} />
            </FormMeta>
          </ClientProvider>
        </ToastProvider>
      )}
    </AuthLayout>
  )
}

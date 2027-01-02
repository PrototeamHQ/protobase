import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { isApiError, type Client, type PublicForm } from '@protobase/client'
import { formPath, type RecordAddress } from '@protobase/schema'
import { recordAddressText } from '@protobase/schema/internal'
import { AuthLayout } from '../auth/auth-layout'
import { useSignInAddress } from '../auth/use-sign-in-address'
import { useAuth } from '../auth/auth-provider'
import { ApiProvider, ClientProvider, useClient, type ApiProviderProps } from '../data/api-provider'
import { keys } from '../data/query-keys'
import { humanize } from '../live/naming'
import { buttonClass } from '../primitives/button'
import { RouteLink } from '../primitives/route-link'
import { useDocumentTitle } from '../app/document-title'
import { useRouter } from '../app/router'
import { Notice } from '../app/meta-gate'
import { text as metaText } from '../app/meta-gate-messages'
import { ToastProvider } from '../toasts'
import { AboutRecord } from './about-record'
import { FormListPage } from './form-list-page'
import { FormMeta } from './form-meta'
import { FormRenderer } from './form-renderer'
import { holdsPicture } from './form-tree'
import { text } from './messages'
import { Opening } from './opening'
import { proveHuman } from './prove-human'

type FormPageProps = { name: string; step?: string; about?: RecordAddress; submission?: string }
type Api = Pick<ApiProviderProps, 'baseUrl' | 'client'>

// Opens the form with the client around it; `unauthenticated` shows in its place when that client may not
const OpenForm = ({ name, step, about, submission, unauthenticated }: FormPageProps & { unauthenticated: ReactNode }) => {
  const client = useClient()
  // Read once: a form read again under what is filled in, back from the camera or online, could ask other questions
  const form = useQuery({ queryKey: keys.publicForm(name, about && recordAddressText(about), submission), queryFn: () => client.form(name, about, submission), staleTime: Infinity, ...(submission !== undefined && { gcTime: 0 }), refetchOnWindowFocus: false, refetchOnReconnect: false })
  if (form.isPending) return <Opening />
  if (form.error) {
    if (isApiError(form.error) && form.error.status === 404) return <Notice title={text('notFound')}>{text('noForm')}</Notice>
    if (isApiError(form.error) && form.error.status === 401) return unauthenticated
    if (isApiError(form.error) && form.error.status === 403) return <Notice title={text('noAccess')}>{text(submission === undefined ? 'mayNotFillIn' : 'mayNotChange')}</Notice>
    return <Notice title={metaText('cannotReach')}>{isApiError(form.error) ? form.error.message : metaText('noAnswer')}</Notice>
  }
  return <LoadedForm form={form.data} {...(step !== undefined && { step })} />
}

/**
 * `/-/forms/<name>`: a form's page. A public one is for anyone, signed in or not: it opens without a token and sends with
 * a bot check its browser solves. One for people who sign in opens, from `api`, as the person signed in, and asks a visitor
 * to sign in. Once sent, its thanks show in its place. One saved to finish later leads to the list, where it waits, and
 * with `submission` a filled-in form opens again with its answers. Without a name, `/-/forms`, it lists the forms to fill in.
 */
export const PublicFormPage = ({ api, name, about, brokenAbout, ...page }: Partial<FormPageProps> & { api: Api; brokenAbout?: true }) => {
  if (brokenAbout) return <Notice title={text('brokenAddress')}>{text('brokenAbout')}</Notice>
  const record = about && { about }
  if (name === undefined) return <AsSignedIn api={api} signIn={text('signInToList')}><FormListPage {...record} /></AsSignedIn>
  const form = { name, ...page, ...record }
  const signIn = <SignInFirst title={text('signInFirst')} />
  return (
    <ApiProvider {...api}>
      <OpenForm {...form} unauthenticated={<AsSignedIn api={api} signIn={text('signInFirst')}><OpenForm {...form} unauthenticated={signIn} /></AsSignedIn>} />
    </ApiProvider>
  )
}

const AsSignedIn = ({ api, signIn, children }: { api: Api; signIn: string; children: ReactNode }) => {
  const { state, session, markSignedOut } = useAuth()
  if (state.kind === 'loading') return <Opening />
  if (state.kind !== 'signed-in') return <SignInFirst title={signIn} />
  return <ApiProvider {...api} token={session.token} onUnauthenticated={markSignedOut}>{children}</ApiProvider>
}

const SignInFirst = ({ title }: { title: string }) => {
  const signIn = useSignInAddress().link()
  return (
    <AuthLayout title={title}>
      <RouteLink to={signIn} className={buttonClass({ variant: 'primary' })}>
        {text('signIn')}
      </RouteLink>
    </AuthLayout>
  )
}

const LoadedForm = ({ form, step }: { form: PublicForm; step?: string }) => {
  const client = useClient()
  const title = form.title ?? form.view.names?.singular ?? humanize(form.resource.name)
  useDocumentTitle(title)
  const { navigate } = useRouter()
  const queryClient = useQueryClient()
  const [sent, setSent] = useState(false)
  const changes = form.submission !== undefined && !form.submission.draft
  const send = async (values: Record<string, unknown>, { unfinished }: { unfinished: boolean }) => {
    if (!unfinished && !form.submission) return sendNew(values)
    await client.saveForm(form.name, values, { draft: unfinished, ...(form.version !== undefined && { version: form.version }), ...(form.about && { about: form.about }), ...(form.submission && { submission: form.submission }) })
  }
  const onSent = ({ unfinished }: { unfinished: boolean }) => {
    void queryClient.invalidateQueries({ queryKey: keys.formList().slice(0, 1) })
    if (unfinished) navigate(formPath({ ...(form.about && { about: form.about }) }))
    else setSent(true)
  }
  const sendNew = async (values: Record<string, unknown>) =>
    client.submitForm(form.name, values, form.access === 'public' ? await proveHuman(client, form.name) : undefined, form.version, form.about)
  // A file answer is uploaded to the form, which need not be a resource of the app
  const formClient = useMemo((): Client => ({
    ...client,
    upload: (_, question, file, options) => client.uploadToForm(form.name, question, file, { ...options, ...(form.version !== undefined && { version: form.version }), ...(form.about && { about: form.about }), ...(form.submission && { submission: form.submission.key }) }),
  }), [client, form])
  const records = form.submission?.about ?? (form.about ? [form.about] : [])
  return (
    <AuthLayout title={title} size={holdsPicture(form) ? 'lg' : 'md'} {...(records.length > 0 && { description: <span className="flex flex-col">{records.map((record) => <AboutRecord key={recordAddressText(record)} about={record} label={text('about', { record: record.label })} />)}</span> })}>
      {sent ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="rounded-md bg-success-soft px-3 py-2 text-body font-medium text-success-text">
            {changes ? text('saved') : form.thanks}
          </p>
          {form.about && <AboutRecord about={form.about} label={text('backTo', { record: form.about.label })} />}
        </div>
      ) : (
        <ToastProvider>
          <ClientProvider client={formClient} resourceClient={() => undefined}>
            <FormMeta form={form}>
              <FormRenderer form={form} {...(step !== undefined && { step })} send={send} onSent={onSent} />
            </FormMeta>
          </ClientProvider>
        </ToastProvider>
      )}
    </AuthLayout>
  )
}

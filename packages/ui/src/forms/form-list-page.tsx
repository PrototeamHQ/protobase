import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { isApiError } from '@protobase/client'
import { formPath, type RecordAddress } from '@protobase/schema'
import { recordAddressText } from '@protobase/schema/internal'
import { useDocumentTitle } from '../app/document-title'
import { Notice } from '../app/meta-gate'
import { text as metaText } from '../app/meta-gate-messages'
import { Link } from '../app/router'
import { AuthLayout } from '../auth/auth-layout'
import { useClient } from '../data/api-provider'
import { keys } from '../data/query-keys'
import { AboutRecord } from './about-record'
import { Opening } from './opening'
import { text } from './messages'

/** `/-/forms`: the forms the person signed in may fill in, about the record of the address or about none, each a link to its page. */
export const FormListPage = ({ about }: { about?: RecordAddress }) => {
  const client = useClient()
  useDocumentTitle(text('listTitle'))
  const list = useQuery({ queryKey: keys.formList(about && recordAddressText(about)), queryFn: () => client.forms(about) })
  if (list.isPending) return <Opening />
  if (list.error) {
    const missing = isApiError(list.error) && list.error.status === 404
    return <Notice title={missing ? text('notFound') : metaText('cannotReach')}>{isApiError(list.error) ? list.error.message : metaText('noAnswer')}</Notice>
  }
  const { forms, about: record } = list.data
  return (
    <AuthLayout title={text('listTitle')} {...(record && { description: <AboutRecord about={record} label={text('about', { record: record.label })} /> })}>
      {forms.length === 0 ? (
        <p className="text-muted-foreground">{text('noForms')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {forms.map(({ name, title }) => (
            <li key={name}>
              <Link to={formPath({ name, ...(about && { about }) })} className="flex min-h-11 items-center justify-between gap-3 py-2 font-medium hover:text-primary-text">
                {title}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AuthLayout>
  )
}

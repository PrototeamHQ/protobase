import { useRef, useState } from 'react'
import { addressPlaceholders, fillAddress } from '@protobase/schema/internal'
import { humanize } from '../../live/naming'
import { Notice, useAdminMeta } from '../meta-gate'
import { ComposedPage } from '../pages/composed-page'
import { RecordOpens } from '../record-opens'
import { CreatePage } from './create-page'
import { valuesText } from './kept-answers'
import { text } from './messages'

type CreateRouteProps = { resource: string; values?: Readonly<Record<string, string>> }

/**
 * `/:resource/new`: the view's create page when it names one, its parameters the address's `values`, else the create
 * form, started again when the address's `values` change, but for the values a form that keeps its answers wrote there.
 */
export const CreateRoute = ({ resource, values }: CreateRouteProps) => {
  const meta = useAdminMeta()
  const view = meta.views[resource]
  // The values a form that keeps its answers wrote there itself, which start nothing again
  const kept = useRef<string>(undefined)
  const shown = valuesText(values)
  const [seen, setSeen] = useState(shown)
  const [started, setStarted] = useState(0)
  if (shown !== seen) {
    setSeen(shown)
    if (shown !== kept.current) setStarted(started + 1)
  }
  if (view?.createOpens && addressPlaceholders(view.createOpens).every((name) => values?.[name])) return <RecordOpens to={fillAddress(view.createOpens, values)} />
  if (!view?.create) return <CreatePage key={started} resource={resource} values={values} onKept={(text) => (kept.current = text)} />
  if (!meta.pages[view.create.page]) return <Notice title={text('notAllowed')}>{text('cannotCreate', { plural: view.names?.plural.toLowerCase() ?? humanize(resource) })}</Notice>
  return <ComposedPage name={view.create.page} create={resource} {...(values && { params: values })} />
}

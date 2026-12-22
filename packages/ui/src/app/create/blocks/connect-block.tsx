import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import type { ConnectProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../../data/api-provider'
import { Button } from '../../../primitives/button'
import { ErrorBanner } from '../../error-banner'
import { queryText } from '../../dialogs/flow-steps'
import { useFlowForm, withoutSecrets } from '../../dialogs/flow-form'
import { stashAnswers, useStashPlace } from '../../page-form/stashed-answers'
import { filledValue } from '../../dialogs/form-scope'
import { useAdminMeta } from '../../meta-gate'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { RecordScope } from '../../pages/record-scope'
import { useRecordPageAround } from '../../record-page-blocks/record-page-context'
import { useRouter } from '../../router'
import { useHolds } from '../../state/state-reads'
import { useRefreshPage } from '../../pages/use-layout-data'
import { useReportRead } from '../../state/read-states'
import { useAppAddress } from '../../use-app-address'
import { useCreateSession } from '../create-session'
import { useRecordForm } from '../record-form'
import { connectedMark, connectUrl, connectWindowName, draftValues, isConnectMessage } from './connect-window'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

const popupFeatures = 'popup,width=640,height=760'

/**
 * Where a connection's answer goes, and the address the site returns to: a dialog's or a page form's, which only a popup
 * keeps; a create page's, whose draft goes into the address; or a record page's, which the site returns to as it is.
 * `leaves` says whether a blocked popup opens the site in this tab, and `fills` whether the answer fills the form.
 */
type Host = { data: Readonly<Record<string, unknown>>; answered: (name: string, answer: unknown) => void; fill?: (values: Readonly<Record<string, unknown>>) => void; resource: string; leaves: boolean; beforeLeaving?: () => void; returnTo: (name: string) => string }

const useHost = (): Host | undefined => {
  const flow = useFlowForm()
  const stash = useStashPlace()
  const session = useCreateSession()
  const form = useRecordForm()
  const page = useRecordPageAround()
  const meta = useAdminMeta()
  const { path, params, basePath } = useRouter()
  const { address, href } = useAppAddress()
  // The page it is on, with the connection's mark beside the address's other parameters
  const here = (name: string) => {
    const query = new URLSearchParams(params)
    query.set(name, connectedMark)
    return new URL(`${basePath}${path}?${query}`, window.location.origin).href
  }
  // A page's form leaves for the site too, keeping its answers in the tab, not the address, to start from on its return
  if (flow && stash) return { data: flow.data, answered: flow.answered, resource: page?.scope.model.name ?? session?.resource ?? '', leaves: true, beforeLeaving: () => stashAnswers(stash.path, stash.at, withoutSecrets(flow.values, stash.secrets)), returnTo: here }
  if (flow) return { data: flow.data, answered: flow.answered, resource: page?.scope.model.name ?? session?.resource ?? '', leaves: false, returnTo: here }
  if (session && form) {
    const model = meta.resources[session.resource]!
    const returnTo = (name: string) => {
      const values = { ...draftValues(model, form.values), [name]: connectedMark }
      return new URL(href({ kind: 'create', resource: session.resource, values, ...(address?.kind === 'create' && address.step && { step: address.step }) }), window.location.origin).href
    }
    return { data: form.data, answered: form.answered, fill: form.fill, resource: session.resource, leaves: true, returnTo }
  }
  if (page && form) return { data: form.data, answered: form.answered, resource: page.scope.model.name, leaves: true, returnTo: here }
  return
}

/**
 * Connects another site, such as an app installed on a code host. Its API function answers the site's `url` for the
 * page's address with a mark of the connection in it, as `return_to`. The site opens in a popup, whose return page hands
 * the address's values back to this one and closes (`ConnectPopupReturn`). On a create page or a record page, a blocked
 * popup opens the site in this tab instead, and the page starts from the values it comes back with; a page's form does
 * so too, keeping its answers in the tab for its return (`stashAnswers`); in a dialog, which leaving would close, it asks
 * for the popup to be allowed. The values are `@data.<name>` for the
 * children, which draw once it is connected, and on a create page they fill the form too.
 */
export const ConnectBlock = ({ node, children, className }: BlockProps) => {
  const host = useHost()
  const { leaveFor, params, path, navigate } = useRouter()
  const { address } = useAppAddress()
  const { name, function: called, label, help, query = {}, connected: connectedWhen, connectedLabel, connectedHelp, rereads = false, failure } = propsOf<ConnectProps>(node)
  // Connected already, as the condition says, it draws its children at once under its own words
  const already = useHolds(connectedWhen)
  const refreshPage = useRefreshPage()
  const client = useResourceClient(host?.resource ?? '')
  const popup = useRef<Window | null>(null)
  // Back from the site in this tab, the address holds its values, a create page's as the form's
  const given = address?.kind === 'create' ? (address.values ?? {}) : Object.fromEntries(params)
  const returned = given[name] === connectedMark && window.name !== connectWindowName(name)

  useEffect(() => {
    if (!returned) return
    host?.answered(name, given)
    // Taken once, the mark and what the site added after it leave the address, so a reload starts afresh; the page's
    // own parameters, which came before the mark, stay. A create page keeps its values in the address as the form's.
    if (address?.kind === 'create') return
    const entries = [...params]
    const kept = entries.slice(0, entries.findIndex(([key]) => key === name))
    const query = new URLSearchParams(kept).toString()
    navigate(query ? `${path}?${query}` : path, { replace: true, keepScroll: true })
  }, [])
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup.current || !isConnectMessage(event.data, name)) return
      popup.current = null
      host?.answered(name, event.data.values)
      host?.fill?.(event.data.values)
      if (rereads) void refreshPage()
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [host?.answered, host?.fill, name, rereads, refreshPage])

  // Back on this page from the site's window, which may hand nothing back, the page reads again what it shows
  useEffect(() => {
    if (!rereads) return
    const back = () => {
      if (popup.current === null) return
      void refreshPage()
    }
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [rereads, refreshPage])

  const connect = useMutation({
    mutationFn: async (opened: Window | null) => {
      if (!opened && !host!.leaves) throw new Error(text('connectPopupBlocked'))
      const filled = queryText(Object.fromEntries(Object.entries(query).map(([key, value]) => [key, filledValue({ stack: [], form: host!.data }, value, wholePlaceholder)])))
      const answer = await client.invoke<unknown>(called, { query: { ...filled, return_to: host!.returnTo(name) } })
      const url = connectUrl(answer, window.location.origin)
      if (!url) throw new Error(text('connectNoUrl', { function: called }))
      if (!opened) {
        host!.beforeLeaving?.()
        return leaveFor(url)
      }
      popup.current = opened
      opened.location.href = url
    },
    onError: (_, opened) => opened?.close(),
  })

  // How its connecting goes, which `@read.<name>` reads on the page, such as a Show that says its refusal in place of the notes
  useReportRead(name, { loading: connect.isPending, refreshing: false, failed: connect.isError, ...(connect.error && { error: connect.error instanceof Error ? connect.error.message : String(connect.error) }), value: host?.data[name] })
  if (!host) return <Problem>{text('outsideConnect', { type: 'Connect' })}</Problem>
  const answer = host.data[name]
  return (
    <div className={className ?? 'flex flex-col gap-3 py-6'}>
      <div className="flex flex-col items-start gap-1.5">
        {/* The popup opens on the press itself, which browsers allow, and goes to the site once the function answers */}
        <Button className="max-sm:min-h-11" {...(already && { variant: 'ghost' as const })} loading={connect.isPending} onClick={() => connect.mutate(window.open('', connectWindowName(name), popupFeatures))}>
          {already ? (shown(connectedLabel) ?? shown(label)) : shown(label)}
        </Button>
        {(already ? shown(connectedHelp) : shown(help)) && <p className="text-xs text-muted-foreground">{already ? shown(connectedHelp) : shown(help)}</p>}
      </div>
      {connect.error && failure === 'line' ? (
        <p role="alert" className="text-danger-text">{connect.error instanceof Error ? connect.error.message : text('notConnected')}</p>
      ) : (
        connect.error && <ErrorBanner title={text('notConnected')} error={connect.error} />
      )}
      {(answer !== undefined || already) && children.length > 0 && (
        <div className="flex flex-col gap-3">
          <RecordScope value={{ item: answer ?? {} }}>{children}</RecordScope>
        </div>
      )}
    </div>
  )
}

import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import type { ConnectProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../../data/api-provider'
import { Button } from '../../../primitives/button'
import { ErrorBanner } from '../../error-banner'
import { queryText } from '../../dialogs/flow-steps'
import { filledValue } from '../../dialogs/form-scope'
import { useAdminMeta } from '../../meta-gate'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { RecordScope } from '../../pages/record-scope'
import { useRouter } from '../../router'
import { useAppAddress } from '../../use-app-address'
import { useCreateSession } from '../create-session'
import { useRecordForm } from '../record-form'
import { connectedMark, connectUrl, connectWindowName, draftValues, isConnectMessage } from './connect-window'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

const popupFeatures = 'popup,width=640,height=760'

/**
 * Connects another site, such as an app installed on a code host. Its API function answers the site's `url` for the
 * form's address, the draft and a mark of the connection in it, as `return_to`. The site opens in a popup, or in this
 * tab when the browser blocks one; it sends the person back to `return_to` with what it adds. In the popup, that page
 * hands the address's values to this one and closes; in the tab, the page starts from them. They fill the form, and
 * `@data.<name>` holds them for the children, which draw once it is connected.
 */
export const ConnectBlock = ({ node, children, className }: BlockProps) => {
  const session = useCreateSession()
  const form = useRecordForm()
  const meta = useAdminMeta()
  const { leaveFor } = useRouter()
  const { address, href } = useAppAddress()
  const { name, function: called, label, help, query = {} } = propsOf<ConnectProps>(node)
  const client = useResourceClient(session?.resource ?? '')
  const popup = useRef<Window | null>(null)
  const given = address?.kind === 'create' ? (address.values ?? {}) : {}
  const returned = given[name] === connectedMark
  const inPopup = returned && window.name === connectWindowName(name) && window.opener !== null

  // Back from the site: in the popup, the values go to the page that opened it; in this tab, the page started from them
  useEffect(() => {
    if (!returned) return
    if (!inPopup) return form?.answered(name, given)
    ;(window.opener as Window).postMessage({ protobase: 'connect', name, values: given }, window.location.origin)
    window.close()
  }, [])
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup.current || !isConnectMessage(event.data, name)) return
      popup.current = null
      form?.answered(name, event.data.values)
      form?.fill(event.data.values)
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [form?.answered, form?.fill, name])

  const connect = useMutation({
    mutationFn: async (opened: Window | null) => {
      const model = meta.resources[session!.resource]!
      const values = { ...draftValues(model, form!.values), [name]: connectedMark }
      const returnTo = new URL(href({ kind: 'create', resource: session!.resource, values, ...(address?.kind === 'create' && address.step && { step: address.step }) }), window.location.origin).href
      const filled = queryText(Object.fromEntries(Object.entries(query).map(([key, value]) => [key, filledValue({ stack: [], form: form!.values }, value, wholePlaceholder)])))
      const answer = await client.invoke<unknown>(called, { query: { ...filled, return_to: returnTo } })
      const url = connectUrl(answer, window.location.origin)
      if (!url) throw new Error(text('connectNoUrl', { function: called }))
      if (!opened) return leaveFor(url)
      popup.current = opened
      opened.location.href = url
    },
    onError: (_, opened) => opened?.close(),
  })

  if (!session || !form) return <Problem>{text('outsideCreate', { type: 'Connect' })}</Problem>
  if (inPopup) return <p className="py-6 text-muted-foreground">{text('connectedClosing')}</p>
  const answer = form.data[name]
  return (
    <div className={className ?? 'flex flex-col gap-3 py-6'}>
      <div className="flex flex-col items-start gap-1.5">
        {/* The popup opens on the press itself, which browsers allow, and goes to the site once the function answers */}
        <Button className="max-sm:min-h-11" loading={connect.isPending} onClick={() => connect.mutate(window.open('', connectWindowName(name), popupFeatures))}>
          {shown(label)}
        </Button>
        {shown(help) && <p className="text-xs text-muted-foreground">{shown(help)}</p>}
      </div>
      {connect.error && <ErrorBanner title={text('notConnected')} error={connect.error} />}
      {answer !== undefined && children.length > 0 && (
        <div className="flex flex-col gap-3">
          <RecordScope value={{ item: answer }}>{children}</RecordScope>
        </div>
      )}
    </div>
  )
}

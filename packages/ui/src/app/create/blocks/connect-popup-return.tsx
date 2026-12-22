import { useEffect, type ReactNode } from 'react'
import { useRouter } from '../../router'
import { connectedMark, connectWindowName } from './connect-window'
import { text } from '../messages'

const prefix = connectWindowName('')

/**
 * The page a site sends the person back to in a `Connect`'s popup, wherever the `Connect` sits: a create page, a record
 * page, a dialog or a page's `Form`. When the window is that popup and its address carries the connection's mark, the
 * address's values go to the page that opened it, on the app's own origin only, and the window closes; otherwise the
 * app draws as it would.
 */
export const ConnectPopupReturn = ({ children }: { children: ReactNode }) => {
  const { params } = useRouter()
  const name = window.name.startsWith(prefix) ? window.name.slice(prefix.length) : undefined
  const returned = name !== undefined && window.opener !== null && params.get(name) === connectedMark
  useEffect(() => {
    if (!returned) return
    ;(window.opener as Window).postMessage({ protobase: 'connect', name, values: Object.fromEntries([...params].filter(([, value]) => value !== '')) }, window.location.origin)
    window.close()
    // It hands the address it opened at over once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (returned) return <p className="p-6 text-muted-foreground">{text('connectedClosing')}</p>
  return children
}

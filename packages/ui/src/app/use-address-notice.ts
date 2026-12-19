import { useEffect, useState } from 'react'
import { noticeShown } from '@protobase/layout'
import { useRouter } from './router'

/**
 * Whether an address notice shows: when the address the page opens at holds the query parameter `param`, with `value`
 * when it names one, such as `?checkout=done` on a payment's return. It then takes the parameter out of the address in
 * place, so a reload or a shared link does not show it again, and keeps showing until the page is left. Without
 * `param` it always shows.
 */
export const useAddressNotice = (param: string | undefined, value: string | undefined) => {
  const { path, params, navigate } = useRouter()
  const [shown] = useState(() => noticeShown({ param, value }, Object.fromEntries(params)))
  useEffect(() => {
    if (!shown || param === undefined || !params.has(param)) return
    const rest = new URLSearchParams(params)
    rest.delete(param)
    const query = rest.toString()
    navigate(query ? `${path}?${query}` : path, { replace: true, keepScroll: true })
  }, [shown, param, params, path, navigate])
  return shown
}

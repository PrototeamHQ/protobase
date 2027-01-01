import { useMemo } from 'react'
import { readFormAddress } from '@protobase/schema'
import { useRouter } from '../app/router'

/** The form the address shows, `/-/forms/<name>`, and its step, as logical values; `undefined` on any other page. */
export const useFormAddress = () => {
  const { path, params } = useRouter()
  const query = params.toString()
  return useMemo(() => readFormAddress(query ? `${path}?${query}` : path), [path, query])
}

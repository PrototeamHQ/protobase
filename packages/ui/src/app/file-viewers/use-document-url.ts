import { useEffect, useState } from 'react'
import { useResourceClient } from '../../data/api-provider'

type Read = { url: string } | { error: unknown }

/**
 * A URL that the viewer and the download link read a record's document from: its file, read once with the person's own
 * token, which a link to the document's address would not send. `undefined` while it is read, or the error reading it gave. The
 * file is let go when its page closes; it is not a query, whose answers are kept between starts.
 */
export const useDocumentUrl = (resource: string, key: string, name: string) => {
  const client = useResourceClient(resource)
  const [read, setRead] = useState<Read>()
  useEffect(() => {
    const closed = new AbortController()
    let url: string | undefined
    client.document(resource, key, name, { signal: closed.signal }).then(
      (file) => {
        if (closed.signal.aborted) return
        url = URL.createObjectURL(file)
        setRead({ url })
      },
      (error: unknown) => {
        if (!closed.signal.aborted) setRead({ error })
      },
    )
    return () => {
      closed.abort()
      setRead(undefined)
      if (url !== undefined) URL.revokeObjectURL(url)
    }
  }, [client, resource, key, name])
  return read
}

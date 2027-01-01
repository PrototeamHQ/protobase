import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { KeyValue } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { PreconditionFailedError } from '@protobase/client'
import { useClient } from './api-provider'
import { invalidateResource, keys } from './query-keys'
import type { LiveRecord } from './use-record'

export type UpdateArgs = { patch: Record<string, unknown>; etag: string }

/**
 * PATCH with `If-Match`. On success the cached record gets the new ETag and lists refetch;
 * a `412` rejects with `PreconditionFailedError`, which `isConflict` recognises.
 */
export const useUpdateRecord = (resource: string, key: KeyValue | readonly KeyValue[]) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const encoded = encodeKey(key)
  return useMutation({
    mutationFn: ({ patch, etag }: UpdateArgs): Promise<LiveRecord> => client.update(resource, key, patch, etag),
    onSuccess: (stored) => {
      queryClient.setQueryData(keys.record(resource, encoded), stored)
      // What the system it is synced with does not have yet, which the save changed
      void queryClient.invalidateQueries({ queryKey: keys.recordSync(resource, encoded) })
      void invalidateResource(queryClient, [resource])
    },
  })
}

export const isConflict = (error: unknown) => error instanceof PreconditionFailedError

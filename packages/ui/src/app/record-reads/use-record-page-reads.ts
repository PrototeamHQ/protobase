import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import type { ResourceModel } from '@protobase/schema'
import { useClient } from '../../data/api-provider'
import { useIsXs } from '../../lib/use-media-query'
import { useAdminMeta } from '../meta-gate'
import { builtInFields } from '../field-types/built-in-fields'
import { layoutFor } from '../record-layout'
import { recordPageQueries, type RecordShown } from './record-page-queries'

/**
 * Starts the reads of a record page's related sections, history and comments as the page opens, in one wave with the
 * record's own read; each section then finds its query running or answered once it draws.
 */
export const useRecordPageReads = (model: ResourceModel | undefined, shown: RecordShown) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const { resources, views } = useAdminMeta()
  const fieldTypes = builtInFields
  const xs = useIsXs()
  const view = model && views[model.name]
  const { recordKey, tab, params, open } = shown
  // The address's groups and parameters as one value each, so the same ones start nothing again
  const opened = open?.join('\n')
  const named = params && JSON.stringify(params)
  const started = useMemo(
    () => (model ? recordPageQueries({ client, queryClient, resources, views, fieldTypes, xs }, model, layoutFor(model, view, false), { recordKey, ...(tab !== undefined && { tab }), ...(named && { params: JSON.parse(named) as Record<string, string> }), ...(opened && { open: opened.split('\n') }) }) : []),
    [client, queryClient, resources, views, fieldTypes, xs, model, view, recordKey, tab, named, opened],
  )
  useEffect(() => {
    for (const query of started) void query.start(queryClient)
  }, [started, queryClient])
}

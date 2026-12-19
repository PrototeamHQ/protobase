import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { frameOwnProps, isFrameNode, type LayoutNode } from '@protobase/layout'
import type { FrameContext } from '@protobase/frame/protocol'
import { useResourceClient } from '../../data/api-provider'
import type { FrameViewedFile } from './frame-slots'
import { PageSkeleton } from '../file-viewers/page-skeleton'
import { FileReadError } from '../file-viewers/use-file-text'
import { useViewedResource } from '../file-viewers/viewed-resource'
import { RenderNode } from '../pages/render-node'
import { FrameHost } from './frame-host'
import { useFrameActions } from './frame-element'

const noReads = {}

/**
 * A file field's file opened in a frame element (`r.report.frame(<ReportViewer />)`, `needs: 'file'`): the host reads
 * the file from the API that serves the record, as a viewer does, and the frame gets its content as a Blob.
 */
export const FrameFileViewer = ({ node, file }: { node: LayoutNode; file: FrameViewedFile }) => {
  const resource = useViewedResource()
  const client = useResourceClient(resource)
  const content = useQuery({
    queryKey: ['file-blob', resource, file.uri],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const response = await fetch(client.fileReadUrl(resource, file))
      if (!response.ok) throw new FileReadError(response.status)
      return response.blob()
    },
  })
  const context = useMemo((): FrameContext => (content.data ? { resource, file: { name: file.name, type: file.type, content: content.data } } : {}), [content.data, file.name, file.type, resource])
  const props = useMemo(() => (isFrameNode(node) ? frameOwnProps(node) : {}), [node])
  const { action, prompts } = useFrameActions(() => undefined)
  if (!isFrameNode(node)) throw new Error(`The viewer of ${file.name} holds no frame element`)
  if (content.error) throw content.error
  if (!content.data) return <PageSkeleton name={file.name} />
  const fallback = node.fallback && <>{node.fallback.map((child, index) => (typeof child === 'string' ? child : <RenderNode key={index} node={child} />))}</>
  return (
    <div className="px-4 py-4 md:px-10">
      <FrameHost name={node.type} spec={node.frame} fallback={fallback} props={props} context={context} reads={noReads} action={action} />
      {prompts}
    </div>
  )
}

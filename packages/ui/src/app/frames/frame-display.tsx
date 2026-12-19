import { useMemo } from 'react'
import { frameOwnProps, isFrameNode, type LayoutNode } from '@protobase/layout'
import type { ListDisplayModel, ResourceModel } from '@protobase/schema'
import type { FrameContext } from '@protobase/frame/protocol'
import type { FrameListRows } from './frame-slots'
import { RenderNode } from '../pages/render-node'
import { FrameHost } from './frame-host'
import { useFrameActions } from './frame-element'

const noReads = {}

/**
 * A list display drawn by a frame element (`d.frame`): the frame gets the rows the list page loads as its context, and
 * runs the view's actions on one of them by its key. Its fallback, drawn where it does not run, reads the same list.
 */
export const FrameDisplay = ({ model, display, list }: { model: ResourceModel; display: Extract<ListDisplayModel, { kind: 'frame' }>; list: FrameListRows }) => {
  const node = display.frame as unknown as LayoutNode
  const context = useMemo((): FrameContext => ({ resource: model.name, list: { rows: list.rows.map(({ key, record }) => ({ key, record })), total: list.total } }), [model.name, list.rows, list.total])
  const { action, prompts } = useFrameActions((request) => {
    const row = request.read === undefined && request.key !== undefined ? list.rows.find((each) => each.key === request.key) : undefined
    return row && { model, record: row.record, key: row.key }
  })
  // The server refuses a frame display without a frame element as it starts
  if (!isFrameNode(node)) throw new Error(`Display "${display.name}" holds no frame element`)
  const fallback = node.fallback && <>{node.fallback.map((child, index) => (typeof child === 'string' ? child : <RenderNode key={index} node={child} />))}</>
  return (
    <div className="min-w-0 flex-1">
      <FrameHost name={node.type} spec={node.frame} fallback={fallback} props={frameOwnProps(node)} context={context} reads={noReads} action={action} />
      {prompts}
    </div>
  )
}

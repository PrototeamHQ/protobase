import { useMemo, useRef, useState, type ReactNode } from 'react'
import { frameOwnProps, type FrameSpec, type LayoutNode } from '@protobase/layout'
import { unmarkFieldRefs } from '@protobase/schema/internal'
import type { FrameContext } from '@protobase/frame/protocol'
import { useElementReads } from '../pages/component-reads'
import { useLayoutRecord, type LayoutRecord } from '../pages/record-scope'
import { FrameAction, type PendingFrameAction } from './frame-action'
import { FrameHost, type FrameHostProps } from './frame-host'
import type { FrameActionRequest } from './frame-requests'
import { frameRecord, rowRecord } from './frame-rows'

type FrameNode = LayoutNode & { frame: FrameSpec }

/**
 * Runs the actions a frame asks for, one after another in the order it asked: `targetOf` says which record each runs
 * on, and each asks first as its button does. Gives the host's action handler and the prompts to draw.
 */
export const useFrameActions = (targetOf: (request: FrameActionRequest) => LayoutRecord | undefined) => {
  // The first runs, the rest wait their turn; each comes off once it ended
  const [queue, setQueue] = useState<ReadonlyArray<PendingFrameAction & { id: number }>>([])
  const asked = useRef(0)
  const action: FrameHostProps['action'] = (request) =>
    new Promise((resolve) => {
      const on = targetOf(request)
      if (!on) return resolve({ ok: false, problem: `No record to run "${request.name}" on` })
      const pending = {
        id: ++asked.current,
        name: request.name,
        on,
        done: (outcome: Parameters<PendingFrameAction['done']>[0]) => {
          setQueue((waiting) => waiting.filter((entry) => entry !== pending))
          resolve(outcome)
        },
      }
      setQueue((waiting) => [...waiting, pending])
    })
  const pending = queue[0]
  return { action, prompts: pending && <FrameAction key={pending.id} pending={pending} /> }
}

/**
 * A frame element in a tree: a frame of the page, or of the record around it, which it gets as its context. Its
 * declared reads come from the page's plan, or are read here outside one, and its actions run on that record or on a
 * row of a read.
 */
export const FrameElement = ({ node, at, fallback }: { node: FrameNode; at?: string; fallback: ReactNode }) => {
  const around = useLayoutRecord()
  const record = node.frame.needs === 'record' ? around : undefined
  const declared = useElementReads(node, at)
  const names = node.frame.reads ?? []
  const rows = names.map((name) => declared[name]?.rows)
  // The rows stay the same arrays until they change, so the frame hears of a change only
  const reads = useMemo(() => Object.fromEntries(names.map((name, index) => [name, rows[index] ?? []])), rows)
  const context = useMemo((): FrameContext => (record ? { resource: record.model.name, record: frameRecord(record.model, record.record) } : {}), [record])
  // Field references reach the frame as the names they reference, as a custom component's do
  const props = useMemo(() => unmarkFieldRefs(frameOwnProps(node)) as Record<string, unknown>, [node])
  const { action, prompts } = useFrameActions((request) => {
    if (request.read === undefined) return request.key === undefined ? record : undefined
    const read = declared[request.read]
    return read && request.key !== undefined ? rowRecord(read.model, read.rows, request.key) : undefined
  })
  return (
    <>
      <FrameHost name={node.type} spec={node.frame} fallback={fallback} props={props} context={context} reads={reads} action={action} />
      {prompts}
    </>
  )
}

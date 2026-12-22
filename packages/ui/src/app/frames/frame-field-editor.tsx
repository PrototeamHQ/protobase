import { useMemo, useRef, useState } from 'react'
import { frameOwnProps, isFrameNode, type LayoutNode } from '@protobase/layout'
import type { FieldModel } from '@protobase/schema'
import type { FrameContext } from '@protobase/frame/protocol'
import { useLayoutRecord } from '../pages/record-scope'
import { RenderNode } from '../pages/render-node'
import { FrameHost } from './frame-host'
import { useFrameActions } from './frame-element'
import { frameRecord } from './frame-rows'

const noReads = {}

/**
 * A field's editor drawn by a frame element (`r.body.frame(<Editor />)`, `needs: 'form'`): the frame gets the
 * field's value and sets it; the form keeps the draft, and Save writes it. A value the form changes itself, such as
 * after Discard or a reload, reaches the frame as a reset. What the frame says of its value's validity shows under it.
 */
export const FrameFieldEditor = ({ node, field, value, onChange, invalid }: { node: LayoutNode; field: FieldModel; value: unknown; onChange: (value: unknown) => void; invalid: boolean }) => {
  const around = useLayoutRecord()
  // The value the frame set last: while the form holds it, it is the frame's draft, otherwise the frame is told
  const own = useRef<{ value: unknown }>(undefined)
  const [validity, setValidity] = useState<{ valid: boolean; message?: string }>({ valid: true })
  const context = useMemo((): FrameContext => (around ? { resource: around.model.name, record: frameRecord(around.model, around.record) } : {}), [around])
  const props = useMemo(() => (isFrameNode(node) ? frameOwnProps(node) : {}), [node])
  const { action, prompts } = useFrameActions((request) => (request.read === undefined && request.key === undefined ? around : undefined))
  if (!isFrameNode(node)) throw new Error(`The editor of ${field.name} holds no frame element`)
  const fallback = node.fallback && <>{node.fallback.map((child, index) => (typeof child === 'string' ? child : <RenderNode key={index} node={child} />))}</>
  const form = {
    value,
    readOnly: false,
    invalid: invalid || !validity.valid,
    dirty: own.current !== undefined && own.current.value === value,
    set: (next: unknown) => {
      own.current = { value: next }
      onChange(next)
    },
    validity: (valid: boolean, message?: string) => setValidity({ valid, ...(message !== undefined && { message }) }),
  }
  return (
    <div className="flex flex-col gap-1">
      <FrameHost name={node.type} spec={node.frame} fallback={fallback} props={props} context={context} reads={noReads} form={form} action={action} />
      {!validity.valid && validity.message && <p className="text-xs text-danger-text">{validity.message}</p>}
      {prompts}
    </div>
  )
}

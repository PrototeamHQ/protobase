import type { ListDisplayModel, ResourceModel } from '@protobase/schema'
import { useFrameSlots, type FrameListRows } from '../frames/frame-slots'

/** A list display drawn by a frame element (`d.frame`), as the shell draws frames; nothing outside it. */
export const FrameListDisplay = ({ model, display, list }: { model: ResourceModel; display: Extract<ListDisplayModel, { kind: 'frame' }>; list: FrameListRows }) => {
  const Display = useFrameSlots()?.listDisplay
  return Display ? <Display model={model} display={display} list={list} /> : null
}

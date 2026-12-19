import type { LayoutNode } from '@protobase/layout'
import { useFrameSlots } from '../frames/frame-slots'
import type { FileViewer, FileViewerProps } from './file-viewer'

const FrameViewer = ({ node, file, siblings }: FileViewerProps & { node: LayoutNode }) => {
  const Viewer = useFrameSlots()?.fileViewer
  if (!Viewer) throw new Error(`${file.name} opens in a frame, which only the app draws`)
  return <Viewer node={node} file={file} siblings={siblings} />
}

const viewers = new WeakMap<LayoutNode, FileViewer>()

/** The viewer of a file field a frame element opens: one per element, so it keeps its place as the page draws again. */
export const frameFileViewer = (node: LayoutNode): FileViewer => {
  const known = viewers.get(node)
  if (known) return known
  const viewer: FileViewer = { component: (props) => <FrameViewer node={node} {...props} /> }
  viewers.set(node, viewer)
  return viewer
}

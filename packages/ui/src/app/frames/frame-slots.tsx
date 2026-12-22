import { createContext, useContext, type ComponentType, type ReactNode } from 'react'
import type { FrameSpec, LayoutNode } from '@protobase/layout'
import type { FieldModel, ListDisplayModel, ResourceModel } from '@protobase/schema'
import type { SiblingFile } from '../file-viewers/file-viewer'

/** A file a frame viewer opens: its name, media type, stored `uri` and link. */
export type FrameViewedFile = { uri: string; name: string; type: string; size?: number; url: string }

/** The rows a list display draws, by key, as the list page loads them. */
export type FrameListRows = { rows: Array<{ key: string; record: Record<string, unknown> }>; total: number }

/**
 * How the shell draws frame elements in each slot: in a tree, as a field's editor, as a file's viewer and as a list
 * display. The shell gives them once, above its pages (`ShellFrames`), so the blocks, forms and viewers that place a
 * frame do not import what draws it.
 */
export type FrameSlots = {
  element: ComponentType<{ node: LayoutNode & { frame: FrameSpec }; at?: string; fallback: ReactNode }>
  fieldEditor: ComponentType<{ node: LayoutNode; field: FieldModel; value: unknown; onChange: (value: unknown) => void; invalid: boolean }>
  fileViewer: ComponentType<{ node: LayoutNode; file: FrameViewedFile; siblings: SiblingFile[] }>
  listDisplay: ComponentType<{ model: ResourceModel; display: Extract<ListDisplayModel, { kind: 'frame' }>; list: FrameListRows }>
}

const FrameSlotsContext = createContext<FrameSlots | undefined>(undefined)

export const FrameSlotsProvider = FrameSlotsContext.Provider

/** How frames are drawn here; `undefined` outside the shell, such as in a story of one block, where frames draw their fallback. */
export const useFrameSlots = () => useContext(FrameSlotsContext)

import type { ReactNode } from 'react'
import { FrameBudget } from './frame-budget'
import { FrameDisplay } from './frame-display'
import { FrameElement } from './frame-element'
import { FrameFieldEditor } from './frame-field-editor'
import { FrameFileViewer } from './frame-file-viewer'
import { FrameSlotsProvider, type FrameSlots } from './frame-slots'

const slots: FrameSlots = { element: FrameElement, fieldEditor: FrameFieldEditor, fileViewer: FrameFileViewer, listDisplay: FrameDisplay }

/**
 * Draws the frame elements of the pages below it, in every slot, within one limit of live frames: the shell's, above
 * its pages, one of which shows at a time.
 */
export const ShellFrames = ({ children }: { children: ReactNode }) => (
  <FrameSlotsProvider value={slots}>
    <FrameBudget>{children}</FrameBudget>
  </FrameSlotsProvider>
)

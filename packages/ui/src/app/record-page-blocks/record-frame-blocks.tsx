import { cn } from '../../lib/cn'
import type { BlockProps } from '../pages/blocks/block-props'
import { useRecordPageParts } from './record-page-context'

// The record page's blocks that hold others: its root, its two columns and its sidebar.

/** The record page's root: its blocks in the page's width, the dialogs of its actions, and on a phone the form's Save bar. */
export const RecordPageBlock = ({ children, className }: BlockProps) => {
  const { fieldsRef, preview, dialogs, width, formControls } = useRecordPageParts()
  return (
    // The preview looks as the loaded form will, but takes no input: typing there would be lost when the record loads
    <div ref={fieldsRef} className="flex flex-1 flex-col" inert={preview}>
      {dialogs}
      <div className="flex-1">
        <div className={cn(width !== 'full' && 'mx-auto max-w-[1100px]', 'px-4 pb-8 pt-6 md:px-10 md:py-8', className)}>{children}</div>
      </div>
      {/* On a mobile screen the form's controls stay in view below the record, above the shell's bottom bar */}
      {formControls && <div className="sticky bottom-[var(--pb-sticky-bottom,0px)] z-20 flex shrink-0 items-center gap-2 border-t bg-background p-3 md:hidden">{formControls}</div>}
    </div>
  )
}

/** The main column beside the sidebar on a wider screen. */
export const RecordColumnsBlock = ({ children, className }: BlockProps) => <div className={cn('grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_300px] md:gap-12', className)}>{children}</div>

/** The main column: the view's record items. */
export const RecordMainBlock = ({ className }: BlockProps) => <div className={cn('divide-y divide-border', className)}>{useRecordPageParts().main}</div>

/** The column beside the main one. */
export const RecordSidebarBlock = ({ children, className }: BlockProps) => (
  // Beside the main column the sidebar stays in view below the top bar, and scrolls on its own when taller than the window
  <aside className={cn('space-y-4 md:sticky md:top-[var(--pb-sticky-top,0px)] md:max-h-[calc(100dvh-var(--pb-sticky-top,0px)-var(--pb-sticky-bottom,0px))] md:self-start md:overflow-y-auto md:pb-4 md:pt-8', className)}>{children}</aside>
)

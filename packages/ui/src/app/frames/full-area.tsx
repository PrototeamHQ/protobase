import type { ReactNode } from 'react'
import { usePageScroll } from '../../app-shell'

/**
 * The content area of a record page that fills it, where the page does not scroll. The one grid cell stretches its
 * child to the area's width and height.
 */
export const FullArea = ({ children }: { children: ReactNode }) => {
  usePageScroll(false)
  return <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]">{children}</div>
}

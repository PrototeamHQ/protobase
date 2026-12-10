import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export type ShellBannerProps = {
  /** What the banner is about, its region's name for screen readers. */
  label: string
  icon: LucideIcon
  children: ReactNode
}

/** A warning across the page directly below the top bar, in `AppShell`'s `banner`: its icon, then what it says and does. */
export const ShellBanner = ({ label, icon: Icon, children }: ShellBannerProps) => (
  <div role="region" aria-label={label} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-warning/40 bg-warning-soft px-4 py-2 text-warning-text">
    <Icon aria-hidden className="size-4 shrink-0" />
    {children}
  </div>
)

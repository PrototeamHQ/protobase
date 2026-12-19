import type { LucideIcon } from 'lucide-react'
import { cn } from '../lib/cn'

/** An icon that stands for a value on its own, such as a boolean's `icon` format: `label` is its hover text and its words for screen readers. */
export const IconMark = ({ icon: Icon, label, className }: { icon: LucideIcon; label: string; className?: string }) => (
  <span role="img" aria-label={label} title={label} className={cn('inline-flex items-center', className)}>
    <Icon className="size-3.5 shrink-0" aria-hidden />
  </span>
)

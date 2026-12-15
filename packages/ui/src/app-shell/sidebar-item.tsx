import { TriangleAlert } from 'lucide-react'
import { cn } from '../lib/cn'
import { Tooltip } from '../primitives/tooltip'
import { inApp } from './breadcrumb'
import type { NavItem } from './nav'
import { isTextMode, showsLabelInline, type SidebarMode } from './sidebar-mode'

export type SidebarItemProps = { item: NavItem; mode: SidebarMode; active: boolean; onNavigate?: (href: string) => void; className?: string }

const layout = {
  'text-large': 'h-9 gap-3 px-3 text-sm',
  'text-small': 'h-7 gap-2.5 px-2.5 text-body',
  icon: 'size-9 justify-center',
  'icon-label': 'w-full flex-col gap-0.5 py-1.5 text-[0.625rem]',
  'icon-tooltip': 'size-9 justify-center',
  'icon-expand': 'h-8 gap-3 px-3',
} satisfies Record<SidebarMode, string>

export const SidebarItem = ({ item, mode, active, onNavigate, className }: SidebarItemProps) => {
  const Icon = item.icon
  const button = (
    <a
      onClick={(event) => {
        if (item.onOpen) {
          if (!inApp(event)) return
          event.preventDefault()
          item.onOpen()
          return
        }
        if (!onNavigate) return
        event.preventDefault()
        onNavigate(item.href ?? `#${item.id}`)
      }}
      href={item.href ?? `#${item.id}`}
      aria-label={item.problem ? `${item.label}: ${item.problem}` : item.label}
      aria-current={active ? 'page' : undefined}
      title={item.problem}
      className={cn(
        'flex shrink-0 items-center rounded-md font-medium transition-colors',
        layout[mode],
        active ? 'bg-primary-soft text-primary-text' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        className,
      )}
    >
      <Icon className={cn('shrink-0', mode === 'text-small' ? 'size-4' : 'size-[18px]')} strokeWidth={active ? 2.2 : 1.9} />
      {(showsLabelInline(mode) || mode === 'icon-label') && <span className="whitespace-nowrap">{item.label}</span>}
      {isTextMode(mode) && item.count && (
        <span className="ml-auto rounded bg-muted px-1.5 text-[0.6875rem] tabular-nums text-muted-foreground">{item.count}</span>
      )}
      {isTextMode(mode) && item.problem && <TriangleAlert aria-hidden className="ml-auto size-3.5 shrink-0 text-warning-text" />}
    </a>
  )
  return mode === 'icon-tooltip' ? <Tooltip label={item.label}>{button}</Tooltip> : button
}

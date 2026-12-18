import { ChevronRight } from 'lucide-react'
import type { MouseEventHandler, ReactNode } from 'react'
import type { AppAddress } from '@protobase/schema'
import { AppLink } from './use-app-address'

type LinkRowProps = { to: AppAddress; label: ReactNode; trailing?: ReactNode; onClick?: MouseEventHandler<HTMLAnchorElement> }

/** A list row that links to another page: its label, what follows it, such as a count, and a chevron. */
export const LinkRow = ({ to, label, trailing, onClick }: LinkRowProps) => (
  <AppLink to={to} onClick={onClick} className="group flex items-center justify-between gap-3 rounded-md px-2 py-2 hover:bg-muted">
    <span className="min-w-0 truncate font-medium text-primary-text">{label}</span>
    <span className="flex shrink-0 items-center gap-1 tabular-nums text-muted-foreground">
      {trailing}
      <ChevronRight className="size-4 text-faint-foreground group-hover:text-foreground" />
    </span>
  </AppLink>
)

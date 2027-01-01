import type { ReactNode } from 'react'
import { PageHeader, useTitleInBar } from '../app-shell'

type ListHeadingProps = {
  title: string
  subtitle?: string
  /** Beside the title. */
  actions?: ReactNode
  /** In the title's place, in one row, where a phone's top bar shows the title already. */
  barActions?: ReactNode
}

/**
 * A list page's title, the line under it and its actions. Where a phone's top bar shows the title already, the heading is
 * there for screen readers only and the actions take its place.
 */
export const ListHeading = ({ title, subtitle, actions, barActions }: ListHeadingProps) => {
  const inBar = useTitleInBar(title)
  if (!inBar) return <PageHeader title={title} subtitle={subtitle} subtitleBelow actions={actions} />
  const heading = <h1 className="sr-only">{title}</h1>
  if (!barActions && !subtitle) return heading
  return (
    <div className="flex flex-col gap-2">
      {heading}
      {barActions && <div className="flex flex-wrap items-center gap-2 empty:hidden">{barActions}</div>}
      {subtitle && <p className="break-words text-muted-foreground">{subtitle}</p>}
    </div>
  )
}

import type { ReactNode } from 'react'
import type { BoxProps, TextProps } from '@protobase/layout'
import { useHolds } from '../../state/state-reads'
import { cn } from '../../../lib/cn'
import { propsOf, type BlockProps } from './block-props'

// The plain elements look like nothing of their own: their classes say how they look.

/**
 * An element of its own, such as a panel or a banner: marked current while its `current` holds, and read out as its
 * `label` alone, one line, where it has one; a `note` is a note named by its `label`, whose texts are read too. `title`
 * is its tooltip.
 */
export const BoxBlock = ({ node, children, className }: BlockProps) => {
  const { current, label, note, title } = propsOf<BoxProps>(node)
  const read: Record<string, string> = {
    ...(note === true ? { role: 'note' } : label !== undefined && { role: 'img' }),
    ...(label !== undefined && { 'aria-label': label }),
    ...(title !== undefined && { title }),
  }
  // Only one that may be current reads its condition, so a plain box draws anywhere, such as in a mail
  if (current === undefined) return <div className={className} {...read}>{children}</div>
  return <CurrentBox when={current} className={className} read={read}>{children}</CurrentBox>
}

const CurrentBox = ({ when, className, read, children }: { when: string; className: string | undefined; read: Record<string, string>; children: ReactNode }) => {
  const marked = useHolds(when)
  return (
    <div className={className} {...(marked && { 'aria-current': 'true' as const })} {...read}>
      {children}
    </div>
  )
}

/** Its children side by side. */
export const RowBlock = ({ children, className }: BlockProps) => <div className={cn('flex', className)}>{children}</div>

/** Its children one under another. */
export const ColumnBlock = ({ children, className }: BlockProps) => <div className={cn('flex flex-col', className)}>{children}</div>

/** Text and links in it, as a paragraph, a piece of a line or a heading. */
export const TextBlock = ({ node, children, className }: BlockProps) => {
  const { as: Tag = 'p', title } = propsOf<TextProps>(node)
  // Preformatted text keeps its spaces and lines in a code font, wrapping long ones so the page never scrolls sideways
  if (Tag === 'pre') return <pre className={className ?? 'whitespace-pre-wrap break-words font-mono text-xs'} title={title}>{children}</pre>
  return <Tag className={className} title={title}>{children}</Tag>
}

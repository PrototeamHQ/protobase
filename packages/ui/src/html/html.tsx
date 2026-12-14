import { lazyComponent } from '../app/lazy-component'
import { cn } from '../lib/cn'
import type { HtmlContentProps } from './html-content'
import { hasTag, htmlExcerpt } from './html-text'

/**
 * HTML sanitised, or plain text with its line breaks. DOMPurify loads with the first HTML shown, so an app without an
 * HTML field never loads it; until then HTML shows as its text without tags.
 */
export const Html = lazyComponent(
  () => import('./html-content').then((module) => module.HtmlContent),
  ({ source, className }: HtmlContentProps) => <div className={cn(hasTag(source) ? 'whitespace-normal' : 'whitespace-pre-line', 'break-words', className)}>{hasTag(source) ? htmlExcerpt(source) : source}</div>,
)

import { useMemo } from 'react'
import { cn } from '../lib/cn'
import { hasTag } from './html-text'
import { sanitizeHtml } from './sanitize-html'

// What the theme resets, given back so pasted HTML reads as written; its own inline styles win over these. Its spaces
// and line breaks collapse as HTML's do, even inside text that keeps them, such as a message.
const page = cn(
  'whitespace-normal break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
  '[&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2 [&_pre]:my-2 [&_blockquote]:my-2 [&_table]:my-2 [&_hr]:my-3',
  '[&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_h4]:font-semibold [&_h5]:font-semibold [&_h6]:font-semibold',
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5',
  '[&_a]:text-primary-text [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-primary-hover',
  '[&_pre]:whitespace-pre-wrap [&_code]:font-mono [&_code]:text-[0.9em]',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-border-strong [&_blockquote]:pl-3',
  '[&_table]:max-w-full [&_td]:[overflow-wrap:anywhere] [&_hr]:border-border [&_img]:inline [&_img]:max-w-full',
)

export type HtmlContentProps = {
  source: string
  className?: string
}

/**
 * HTML sanitised before it reaches the page, keeping only formatting, links, lists, tables and images
 * (`html-allowlist.ts`), links opening in a new tab. A value without a tag is plain text and shows with its line breaks.
 */
export const HtmlContent = ({ source, className }: HtmlContentProps) => {
  const html = useMemo(() => (hasTag(source) ? sanitizeHtml(source) : undefined), [source])
  if (html === undefined) return <div className={cn('whitespace-pre-line break-words', className)}>{source}</div>
  return <div className={cn(page, className)} dangerouslySetInnerHTML={{ __html: html }} />
}

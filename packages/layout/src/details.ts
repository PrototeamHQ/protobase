import { defineBlock } from './create-node'
import type { Styled } from './blocks'
import type { LayoutChildren } from './node'

// HTML's <details> and <summary> (https://developer.mozilla.org/en-US/docs/Web/HTML/Element/details): a line that
// opens to show more and closes again, by the browser alone.

/**
 * A `Summary`, its first child, and what it shows when open. `open` shows it open at first. With `name`, whether it is
 * open is kept in the page's address under that name, `true` while open, so a reload or a link opens it as it was: a
 * composed page's parameter, or on a create page one of the answers it keeps with `keepAnswers`.
 */
export type DetailsProps = Styled & { open?: boolean; name?: string; children?: LayoutChildren }
/**
 * The line of a `Details` that is always shown: text, links, `Text as="span"`s and field components; `openText` the
 * text it shows instead while its `Details` is open, such as "Hide advanced options".
 */
export type SummaryProps = Styled & { openText?: string; children?: LayoutChildren }

export const Details = defineBlock<DetailsProps>('Details', false)
export const Summary = defineBlock<SummaryProps>('Summary', false)

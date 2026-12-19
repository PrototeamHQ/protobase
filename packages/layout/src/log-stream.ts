import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutNode } from './node'

/** A line of a log as a function answers it: its text, and `error` or `muted` to tone it. */
export type LogLine = string | { text: string; tone?: 'error' | 'muted' }

/** What a log's function answers each time it is read: the lines after the cursor, the next cursor, and whether the log ended. */
export type LogPage = { lines: LogLine[]; next?: string | number; done?: boolean }

/**
 * A log an API function serves, tailed: `GET /api/functions/<function>` with `query`, then again every `every` seconds
 * (2 by default) with `after` the cursor its last answer gave as `next`, adding the lines it answers, until it answers
 * `done: true`. Its `title` heads it, and `emptyText` shows while it has no line.
 */
export type LogStreamProps = Styled & {
  function: string
  query?: Record<string, string | number | boolean | null>
  every?: number
  title?: string | LayoutNode
  emptyText?: string | LayoutNode
}

export const LogStream = defineBlock<LogStreamProps>('LogStream', false)

/** The query parameter a log's function reads its cursor from. */
export const logCursorParam = 'after'

import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutNode } from './node'

/**
 * A line of a log as a function answers it: its text, `error` or `muted` to tone it, and the `time` and `step` it came
 * at, such as `12:04:31` and `install`, drawn grey before its text.
 */
export type LogLine = string | { text: string; tone?: 'error' | 'muted'; time?: string; step?: string }

/**
 * What a log's function answers each time it is read: the lines after the cursor, the next cursor, and whether the log
 * ended; `emptyText`, the words for a log that ended with no line in place of the block's own, such as "No log is kept
 * for this build any more.".
 */
export type LogPage = { lines: LogLine[]; next?: string | number; done?: boolean; emptyText?: string }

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
  /** The level of its title's heading, 3 by default; 2 for a log that heads a part of the page of its own, such as a build's. */
  titleLevel?: 2 | 3
  /** With `box`, the box's name to a screen reader, such as `build-log`; its title, else its function's name, without it. */
  boxLabel?: string
  emptyText?: string | LayoutNode
  /** A line under the log from its first answer until it ends, such as "Building: new lines appear as they come." */
  runningText?: string | LayoutNode
  /**
   * Draws the log in a box of its own, capped in height, that scrolls by itself and follows its newest line unless the
   * reader scrolled up: a live log the page scrolls would jump on every new line. Off, the page grows with the log.
   */
  box?: boolean
  /**
   * A read that fails says only what the server said, in a red line, in place of a box titled "Could not load": `line`
   * under the lines read before it, `replace` in their place.
   */
  failure?: 'line' | 'replace'
}

export const LogStream = defineBlock<LogStreamProps>('LogStream', false)

/** The query parameter a log's function reads its cursor from. */
export const logCursorParam = 'after'

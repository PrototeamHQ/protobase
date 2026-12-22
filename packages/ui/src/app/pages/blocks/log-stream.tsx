import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { logCursorParam, type LogLine, type LogPage, type LogStreamProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../../data/api-provider'
import { cn } from '../../../lib/cn'
import { Spinner } from '../../../primitives/spinner'
import { failureMessage } from '../../dialogs/failure-message'
import { filledValue, useValueScope } from '../../dialogs/form-scope'
import { ErrorBanner } from '../../error-banner'
import { text } from '../messages'
import { useLayoutRecord } from '../record-scope'
import { propsOf, type BlockProps } from './block-props'

const tones = { error: 'text-danger-text', muted: 'text-muted-foreground' }

const lineOf = (line: LogLine) => (typeof line === 'string' ? { text: line } : line)

type Read = { lines: LogLine[]; done: boolean; answered: boolean; error?: unknown; emptyText?: string }

/**
 * Reads a log from `called` with `query`, then again every `every` seconds while the tab is in view, each time after
 * the cursor its last answer gave, adding the lines it answers, until it answers `done`. A failed read stops it.
 */
const useLog = (resource: string, called: string, query: Record<string, string>, every: number): Read => {
  const client = useResourceClient(resource)
  const [read, setRead] = useState<Read>({ lines: [], done: false, answered: false })
  const key = JSON.stringify(query)
  useEffect(() => {
    let stopped = false
    let cursor: string | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    setRead({ lines: [], done: false, answered: false })
    const next = () => {
      timer = setTimeout(() => (document.visibilityState === 'visible' ? void follow() : next()), every * 1000)
    }
    const follow = async () => {
      const page = await client.invoke<LogPage>(called, { query: { ...query, ...(cursor !== undefined && { [logCursorParam]: cursor }) } }).catch((error: unknown) => {
        if (!stopped) setRead((last) => ({ ...last, done: true, error }))
        return undefined
      })
      if (stopped || !page) return
      if (page.next !== undefined) cursor = String(page.next)
      setRead((last) => ({ lines: [...last.lines, ...(page.lines ?? [])], done: page.done === true, answered: true, ...(page.emptyText !== undefined && { emptyText: page.emptyText }) }))
      if (page.done !== true) next()
    }
    void follow()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
    // The query is named by its text, so a new object of the same values keeps the log
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, called, key, every])
  return read
}

// A box that follows its newest line while the reader is at its end, and stays where they scrolled up to otherwise
const useFollowEnd = (on: boolean, lines: number) => {
  const ref = useRef<HTMLPreElement>(null)
  const atEnd = useRef(true)
  useLayoutEffect(() => {
    const box = ref.current
    if (on && box && atEnd.current) box.scrollTop = box.scrollHeight
  }, [on, lines])
  const onScroll = () => {
    const box = ref.current
    if (box) atEnd.current = box.scrollTop + box.clientHeight >= box.scrollHeight - 8
  }
  return { ref, onScroll }
}

/**
 * A log an API function serves, followed as it grows: its lines in a code font that wraps, toned as the function
 * says, under its title; the page scrolls as it grows, or with `box` a box of its own capped in height scrolls, following
 * the newest line while the reader stays at its end. `emptyText`, or the answer's own, once it ended with no line, and
 * `runningText` under it from its first answer until it ends. A failed read shows in a box titled after the log, or
 * with `failure: 'line'` as what the server said alone, in red, under the lines read before it, or with `'replace'` in
 * their place.
 */
export const LogStreamBlock = ({ node, className }: BlockProps) => {
  const { function: called, query = {}, every = 2, title, titleLevel = 3, boxLabel, emptyText, runningText, box, failure } = propsOf<LogStreamProps>(node)
  const scope = useValueScope()
  const resource = useLayoutRecord()?.model.name ?? ''
  const filled = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(query).flatMap(([name, value]) => {
          const shown = filledValue(scope, value, wholePlaceholder)
          return shown === undefined || shown === null ? [] : [[name, String(shown)]]
        }),
      ),
    [JSON.stringify(query), scope],
  )
  const log = useLog(resource, called, filled, every)
  const follow = useFollowEnd(box === true, log.lines.length)
  const heading = title === undefined ? undefined : String(title)
  return (
    <section aria-label={heading} className={cn('flex flex-col gap-2', className)}>
      {heading && (titleLevel === 2 ? <h2 className="text-base font-semibold tracking-tight">{heading}</h2> : <h3 className="text-sm font-medium">{heading}</h3>)}
      {log.error !== undefined &&
        (failure === 'line' || failure === 'replace' ? (
          <p role="alert" className="text-body text-danger-text">
            {failureMessage(log.error)}
          </p>
        ) : (
          <ErrorBanner title={text('readFailed', { name: heading ?? called })} error={log.error} />
        ))}
      {log.lines.length > 0 && !(failure === 'replace' && log.error !== undefined) ? (
        <pre
          role="log"
          aria-busy={!log.done}
          {...(box && { ref: follow.ref, onScroll: follow.onScroll, tabIndex: 0, 'aria-label': boxLabel ?? heading ?? called })}
          className={cn('whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md bg-muted/60 px-3 py-2 font-mono text-xs text-foreground', box && 'max-h-96 overflow-y-auto overscroll-contain')}
        >
          {log.lines.map(lineOf).map((line, index) => (
            // The log only grows, so a line's place is its identity
            <div key={index} className={line.tone ? tones[line.tone] : undefined}>
              {/* When and in which step it came, grey before what it says */}
              {line.time !== undefined && <span className="mr-2 text-muted-foreground">{line.time}</span>}
              {line.step !== undefined && <span className="mr-2 text-muted-foreground">{line.step}</span>}
              {line.text}
            </div>
          ))}
        </pre>
      ) : log.done && log.error === undefined ? (
        // The function's own words for this log, such as one no longer kept, over the block's; a read that failed says so instead
        (log.emptyText ?? emptyText) !== undefined && <p className="text-sm text-muted-foreground">{String(log.emptyText ?? emptyText)}</p>
      ) : (
        log.error === undefined && <Spinner />
      )}
      {/* Only once it answered, so a log that has ended shows no running line while its first read comes */}
      {log.answered && !log.done && runningText !== undefined && <p className="text-sm text-muted-foreground">{String(runningText)}</p>}
    </section>
  )
}

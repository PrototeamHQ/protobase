import { useEffect, useMemo, useState } from 'react'
import { logCursorParam, type LogLine, type LogPage, type LogStreamProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../../data/api-provider'
import { cn } from '../../../lib/cn'
import { Spinner } from '../../../primitives/spinner'
import { filledValue, useValueScope } from '../../dialogs/form-scope'
import { ErrorBanner } from '../../error-banner'
import { text } from '../messages'
import { useLayoutRecord } from '../record-scope'
import { propsOf, type BlockProps } from './block-props'

const tones = { error: 'text-danger-text', muted: 'text-muted-foreground' }

const lineOf = (line: LogLine) => (typeof line === 'string' ? { text: line } : line)

type Read = { lines: LogLine[]; done: boolean; error?: unknown }

/**
 * Reads a log from `called` with `query`, then again every `every` seconds while the tab is in view, each time after
 * the cursor its last answer gave, adding the lines it answers, until it answers `done`. A failed read stops it.
 */
const useLog = (resource: string, called: string, query: Record<string, string>, every: number): Read => {
  const client = useResourceClient(resource)
  const [read, setRead] = useState<Read>({ lines: [], done: false })
  const key = JSON.stringify(query)
  useEffect(() => {
    let stopped = false
    let cursor: string | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    setRead({ lines: [], done: false })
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
      setRead((last) => ({ lines: [...last.lines, ...(page.lines ?? [])], done: page.done === true }))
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

/**
 * A log an API function serves, followed as it grows: its lines in a code font that wraps, toned as the function
 * says, under its title; the page scrolls as it grows, never a box of its own. `emptyText` while it has no line.
 */
export const LogStreamBlock = ({ node, className }: BlockProps) => {
  const { function: called, query = {}, every = 2, title, emptyText } = propsOf<LogStreamProps>(node)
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
  const heading = title === undefined ? undefined : String(title)
  return (
    <section aria-label={heading} className={cn('flex flex-col gap-2', className)}>
      {heading && <h3 className="text-sm font-medium">{heading}</h3>}
      {log.error !== undefined && <ErrorBanner title={text('readFailed', { name: heading ?? called })} error={log.error} />}
      {log.lines.length > 0 ? (
        <pre role="log" aria-busy={!log.done} className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md bg-muted/60 px-3 py-2 font-mono text-xs text-foreground">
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
      ) : log.done ? (
        emptyText !== undefined && <p className="text-sm text-muted-foreground">{String(emptyText)}</p>
      ) : (
        log.error === undefined && <Spinner />
      )}
    </section>
  )
}

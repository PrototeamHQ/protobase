import { useId, type MouseEvent } from 'react'
import { cn } from '../lib/cn'
import { CountBadge } from '../primitives/count-badge'
import { StatusMark } from '../status/status-mark'
import type { NavRecord, ShownMark } from './nav'
import { markRecords, recordNames, type MarkedRecord } from './record-marks'
import { subRow } from './sidebar-rows'
import { StatusDot } from './status-dot'
import { text } from './messages'

type Mode = 'text-large' | 'text-small'

type RowsProps = { records: MarkedRecord[]; mode: Mode; onNavigate?: (href: string) => void }

// A record's row: its status dot, its title, bold and in the foreground colour when marked strong, dimmed when muted,
// its content, which describes it for screen readers, its person's presence and status, "typing…" while someone types in it, and its count.
const RecordRow = ({ record, mode, onNavigate }: { record: MarkedRecord; mode: Mode; onNavigate?: (href: string) => void }) => {
  const contentId = useId()
  const { ariaLabel, title } = recordNames(record)
  const open = onNavigate && ((event: MouseEvent) => { event.preventDefault(); onNavigate(record.href) })
  const strong = record.mark?.strong === true
  const content = record.content !== undefined && record.content !== null
  return (
    <li>
      <a
        href={record.href}
        onClick={open}
        aria-label={ariaLabel}
        aria-describedby={content ? contentId : undefined}
        title={title}
        aria-current={record.active ? 'page' : undefined}
        className={cn(
          'flex min-w-0 items-center rounded-md transition-colors',
          subRow[mode],
          strong ? 'font-bold' : 'font-medium',
          record.active || strong ? 'text-foreground' : 'text-muted-foreground',
          record.active ? 'bg-muted' : 'hover:bg-muted hover:text-foreground',
          record.mark?.muted && !record.active && 'opacity-60',
        )}
      >
        {record.status && <StatusDot tone={record.status.tone} pulse={record.status.pulse} />}
        <span className="truncate">{record.label}</span>
        {content && <span id={contentId} className="ml-1.5 flex min-w-0 max-w-[50%] shrink-0 items-center overflow-hidden text-xs font-normal">{record.content}</span>}
        {record.mark?.person && <StatusMark {...record.mark.person} textShown="hover" className="ml-1.5 shrink-0" />}
        {record.mark?.typing && <span className="ml-1.5 shrink-0 text-xs font-normal text-muted-foreground">{text('typing')}</span>}
        <CountBadge count={record.mark?.count} className="ml-auto shrink-0" />
      </a>
    </li>
  )
}

const RecordRows = ({ records, mode, onNavigate }: RowsProps) => records.map((record) => <RecordRow key={record.id} record={record} mode={mode} onNavigate={onNavigate} />)

// Calls the group's marks hook, so only a group that has one calls it, always the same hook while it shows.
const MarkedRows = ({ records, useMarks, ...rest }: RowsProps & { useMarks: (records: readonly NavRecord[]) => Record<string, ShownMark> | undefined }) => <RecordRows records={markRecords(records, useMarks(records))} {...rest} />

/** The rows of a sidebar group's records, marked by the group's `useMarks` hook when it has one. */
export const SidebarRecords = ({ records, useMarks, mode, onNavigate }: { records: NavRecord[]; useMarks?: (records: readonly NavRecord[]) => Record<string, ShownMark> | undefined; mode: Mode; onNavigate?: (href: string) => void }) =>
  useMarks ? <MarkedRows records={records} useMarks={useMarks} mode={mode} onNavigate={onNavigate} /> : <RecordRows records={records} mode={mode} onNavigate={onNavigate} />

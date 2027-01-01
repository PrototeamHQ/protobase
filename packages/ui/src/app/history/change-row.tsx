import type { Ref } from 'react'
import { formatDateTime, formatRelativeTime } from '../../format/date'
import { cn } from '../../lib/cn'
import type { ChangedField } from './describe-change'
import { text } from './messages'

export type ChangeRowProps = { who: string; verb: string; /** What wrote for them, such as another system. */ via?: string; at?: string; fields: ChangedField[]; /** The change a link opened. */ current?: boolean; ref?: Ref<HTMLLIElement> }

/** Who did what, and when, in a line. */
export const ChangeTitle = ({ who, verb, via, at }: Pick<ChangeRowProps, 'who' | 'verb' | 'via' | 'at'>) => (
  <>
    <span className="font-medium text-foreground">{who}</span> <span className="font-normal text-muted-foreground">{verb}{via !== undefined && ` ${text('via', { via })}`}</span>{' '}
    {at !== undefined && (
      <time dateTime={at} title={formatDateTime(Date.parse(at))} className="font-normal text-muted-foreground">
        · {formatRelativeTime(Math.max(0, Math.round((Date.now() - Date.parse(at)) / 1000)))}
      </time>
    )}
  </>
)

/** A field's value before and after a change. */
export const BeforeAfter = ({ before, after }: { before: string; after: string | undefined }) => (
  <>
    <del className="text-muted-foreground">{before}</del> → <ins className="no-underline">{after}</ins>
  </>
)

/** One change in a list of them: who did what, when, and each field before and after. */
export const ChangeRow = ({ who, verb, via, at, fields, current, ref }: ChangeRowProps) => (
  <li ref={ref} aria-current={current || undefined} className={cn('flex flex-col gap-1.5 py-3', current ? '-mx-3 bg-surface px-3' : 'first:pt-0 last:pb-0')}>
    <p><ChangeTitle who={who} verb={verb} {...(via !== undefined && { via })} {...(at !== undefined && { at })} /></p>
    {fields.length > 0 && (
      <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">
        {fields.map((field) => (
          <div key={field.name} className="contents">
            <dt className="text-muted-foreground">{field.label}</dt>
            <dd className="min-w-0 break-words">
              {field.before === undefined ? (
                <span className="text-muted-foreground">{text('changed')}</span>
              ) : (
                <BeforeAfter before={field.before} after={field.after} />
              )}
            </dd>
          </div>
        ))}
      </dl>
    )}
  </li>
)

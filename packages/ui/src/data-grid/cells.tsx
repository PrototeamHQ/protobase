import { Paperclip } from 'lucide-react'
import { Avatar } from '../primitives/avatar'
import { Badge } from '../primitives/badge'
import { TrueMark } from '../primitives/true-mark'
import { IconMark } from '../primitives/icon-mark'
import { cn } from '../lib/cn'
import { FileImage } from '../live/file-image'
import { fileShown, shownImage } from '../live/file-values'
import { valueColor } from '../live/value-color'
import type { ColumnSpec, GridRow } from './column-spec'
import { cellText } from './cell-text'
import { formatDateTime } from '../format/date'
import { exactBytesText } from '@protobase/layout'
import { formatTag } from '../locale/active-locale'
import { viewerZone, zoneLabel } from '../format/zone'
import { TruncatedText } from './truncated-text'
import { ContactLink } from '../live/contact-link'
import { text as message } from './messages'

const muted = (text: string) => <span className="text-faint-foreground">{text}</span>

/** A cell of `spec` for `value`; `row`, the row it sits in, gives a link column its link text. */
export const renderCell = (spec: ColumnSpec, value: unknown, row?: GridRow) => {
  if (value === null || value === undefined) return muted('—')
  const text = cellText(spec, value) ?? ''
  switch (spec.kind) {
    case 'text':
      return spec.link ? <ContactLink format={spec.link} value={text} label={row && spec.linkText?.(row)} className="block min-w-0 truncate" /> : <TruncatedText text={text} />
    case 'id':
      return <TruncatedText text={text} className="font-mono text-xs text-muted-foreground" />
    case 'money':
      return <span className="tabular-nums">{text}</span>
    case 'date':
      return <span className="tabular-nums text-muted-foreground">{text}</span>
    case 'datetime':
      return <span className="tabular-nums text-muted-foreground" title={spec.relative ? formatDateTime(Number(value)) : message('shownIn', { zone: zoneLabel(Number(value), viewerZone()) })}>{text}</span>
    case 'number':
      return <span className="tabular-nums">{text}</span>
    case 'signed':
      return <span className={cn('tabular-nums', Number(value) < 0 ? 'text-danger-text' : 'text-success-text')}>{text}</span>
    case 'percent':
      return Number(value) === 0 ? muted('—') : <span className="tabular-nums">{text}</span>
    case 'bytes':
      return (
        <span className="tabular-nums" title={exactBytesText(value, formatTag())}>
          {text}
        </span>
      )
    case 'status':
      return (
        <Badge tone={spec.tones?.[String(value)] ?? 'neutral'} color={valueColor(spec.colors, value)} shape={spec.shape}>
          {text}
        </Badge>
      )
    case 'relation':
      return <TruncatedText text={text} className="font-medium text-primary-text hover:underline" />
    case 'boolean':
      if (spec.mark) return value ? <IconMark icon={spec.mark.icon} label={spec.mark.label} className="text-muted-foreground" /> : null
      return value ? (
        <TrueMark />
      ) : (
        muted(message('no'))
      )
    case 'file': {
      const file = fileShown(value)
      if (!file) return muted('—')
      if ('missing' in file) return <TruncatedText text={file.name} className="text-danger-text" />
      const image = shownImage(value, { width: 20, height: 20 })
      return (
        <span className="inline-flex min-w-0 items-center gap-2">
          {image ? <FileImage image={image} className="size-5 shrink-0 rounded-sm object-cover" /> : <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />}
          <TruncatedText text={file.name} />
        </span>
      )
    }
    case 'user': {
      const user = spec.users?.(String(value))
      if (!user) return <TruncatedText text={text} className="text-muted-foreground" />
      return (
        <span className="inline-flex items-center gap-2 truncate">
          <Avatar initials={user.initials} hue={user.hue} size="xs" className="ring-0" />
          <TruncatedText text={user.name} className="text-muted-foreground" />
        </span>
      )
    }
  }
}

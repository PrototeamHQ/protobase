import { useDensity } from '../primitives/density'
import { cn } from '../lib/cn'
import { TriangleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Avatar } from '../primitives/avatar'
import { Button } from '../primitives/button'
import { FieldControlContext } from '../primitives/field-control'
import { text } from './messages'

export type FieldConflict = { user: { name: string; initials: string; hue: number }; ago: string; theirValue: string; onKeepMine: () => void; onUseTheirs: () => void }

export type FieldProps = {
  /** The control's name, for the browser's autofill. */
  name?: string
  label: string
  /** Marks the label with an asterisk. */
  required?: boolean
  help?: string
  /** A refusal said in the help's place, in red and as an alert, without marking the control invalid. */
  refusal?: string
  example?: string
  error?: string
  /** Says `error` as an alert when it shows, as a browser reads its own check's bubble. */
  errorAlert?: boolean
  conflict?: FieldConflict
  /** Takes the whole row of a grid of two columns, as a text of several lines does. */
  wide?: boolean
  /** Shows a value rather than a control: the label is text that names no control, read before the value. */
  readOnly?: boolean
  /** Shows no label, nor its required mark, for a control whose own content names it, such as a list of boxes. */
  labelHidden?: boolean
  /** With `labelHidden`, the label still names the control to a screen reader, drawn for nobody else. */
  labelForReaders?: boolean
  children: ReactNode
}

/**
 * A labelled form field. The `Input` or `Textarea` inside takes its label, its name, the help and error that describe
 * it and whether it is invalid or required from the field; another control uses `useFieldControl`.
 */
export const Field = ({ name, label, required, help: given, refusal, example, error, errorAlert, conflict, wide, readOnly, labelHidden, labelForReaders, children }: FieldProps) => {
  const id = useId()
  const help = refusal ?? given
  // A compact form's fields: labels and values at 13px, help at 11px
  const compact = useDensity() === 'compact'
  const describedBy = [help && `${id}-help`, example && `${id}-example`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn(wide && 'sm:col-span-2', compact && 'text-[13px] [&_input]:text-[13px] [&_select]:text-[13px] [&_textarea]:text-[13px]')}>
      {/* A label for screen readers alone names the control without showing */}
      {labelForReaders && !readOnly && label !== '' && (
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
      )}
      {!labelHidden && <div className="mb-1.5 flex items-center gap-2">
        {readOnly ? (
          <span className="font-medium text-foreground">{label}</span>
        ) : (
          <label htmlFor={id} className="font-medium text-foreground">
            {label}
            {required && <span className="ml-0.5 text-danger-text" aria-hidden="true">*</span>}
          </label>
        )}
        {conflict && (
          <span className="inline-flex items-center gap-1.5 text-warning-text" title={text('savedDifferent', { name: conflict.user.name })}>
            <TriangleAlert className="size-3.5" />
            <Avatar initials={conflict.user.initials} hue={conflict.user.hue} size="xs" />
          </span>
        )}
      </div>}
      <FieldControlContext value={{ id, name, describedBy, invalid: Boolean(error), required: Boolean(required) }}>{children}</FieldControlContext>
      {help && (
        <p id={`${id}-help`} {...(refusal !== undefined && { role: 'alert' })} className={cn('mt-1.5', refusal !== undefined ? 'text-body text-danger-text' : 'text-muted-foreground', refusal === undefined && (compact ? 'text-[11px]' : 'text-xs'))}>
          {help}
        </p>
      )}
      {example && <p id={`${id}-example`} className="mt-0.5 text-xs text-faint-foreground">{text('example')} {example}</p>}
      {error && <p id={`${id}-error`} {...(errorAlert && { role: 'alert' })} className="mt-1.5 text-body font-medium text-danger-text">{error}</p>}
      {conflict && (
        <div className="mt-2 flex items-center justify-between gap-3 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-body text-warning-text">
          <span>
            <strong>{conflict.user.name}</strong> {text('savedThis', { ago: conflict.ago })} <strong>{conflict.theirValue}</strong>
          </span>
          <span className="flex gap-1.5">
            <Button size="sm" onClick={conflict.onKeepMine}>{text('keepMine')}</Button>
            <Button size="sm" onClick={conflict.onUseTheirs}>{text('useTheirs')}</Button>
          </span>
        </div>
      )}
    </div>
  )
}

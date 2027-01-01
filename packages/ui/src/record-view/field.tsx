import { useDensity } from '../primitives/density'
import { cn } from '../lib/cn'
import { useId, type ReactNode } from 'react'
import { FieldControlContext } from '../primitives/field-control'
import { ConflictMark, type FieldConflict } from './conflict-mark'
import { text } from './messages'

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
  /** Someone else saved another value: a sign beside the label opens it and the choice between both. */
  conflict?: FieldConflict
  /** A sign beside the label, such as of a value that is not saved everywhere yet. */
  mark?: ReactNode
  /** Takes the whole row of a grid of two columns, as a text of several lines does. */
  wide?: boolean
  /** Shows a value rather than a control: the label is text that names no control, read before the value. */
  readOnly?: boolean
  /** Shows no label, nor its required mark, only the signs beside it, for a control whose own content names it, such as a list of boxes. */
  labelHidden?: boolean
  /** With `labelHidden`, the label still names the control to a screen reader, drawn for nobody else. */
  labelForReaders?: boolean
  children: ReactNode
}

/**
 * A labelled form field. The `Input` or `Textarea` inside takes its label, its name, the help and error that describe
 * it and whether it is invalid or required from the field; another control uses `useFieldControl`.
 */
export const Field = ({ name, label, required, help: given, refusal, example, error, errorAlert, conflict, mark, wide, readOnly, labelHidden, labelForReaders, children }: FieldProps) => {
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
      {(!labelHidden || mark || conflict) && <div className="mb-1.5 flex items-center gap-2">
        {labelHidden ? null : readOnly ? (
          <span className="font-medium text-foreground">{label}</span>
        ) : (
          <label htmlFor={id} className="font-medium text-foreground">
            {label}
            {required && <span className="ml-0.5 text-danger-text" aria-hidden="true">*</span>}
          </label>
        )}
        {mark}
        {conflict && <ConflictMark conflict={conflict} />}
      </div>}
      <FieldControlContext value={{ id, name, describedBy, invalid: Boolean(error), required: Boolean(required) }}>{children}</FieldControlContext>
      {help && (
        <p id={`${id}-help`} {...(refusal !== undefined && { role: 'alert' })} className={cn('mt-1.5', refusal !== undefined ? 'text-body text-danger-text' : 'text-muted-foreground', refusal === undefined && (compact ? 'text-[11px]' : 'text-xs'))}>
          {help}
        </p>
      )}
      {example && <p id={`${id}-example`} className="mt-0.5 text-xs text-faint-foreground">{text('example')} {example}</p>}
      {error && <p id={`${id}-error`} {...(errorAlert && { role: 'alert' })} className="mt-1.5 text-body font-medium text-danger-text">{error}</p>}
    </div>
  )
}

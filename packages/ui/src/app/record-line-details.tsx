import { useState } from 'react'
import { Button } from '../primitives/button'
import { ResponsiveDialog } from '../primitives/responsive-dialog'
import { Field } from '../record-view'
import { FieldEditor } from './field-editor'
import { fieldMessage } from './field-errors'
import type { LineCellProps } from './record-lines-cell'
import { text } from './record-messages'

const isFilled = (value: unknown) => value !== undefined && value !== null && value !== ''

/** The button on a line that opens the fields it has no columns for, with how many of them are filled in. */
export const LineDetails = ({ name, fields }: { name: string; fields: LineCellProps[] }) => {
  const [open, setOpen] = useState(false)
  const filled = fields.filter(({ value }) => isFilled(value)).length
  const refused = fields.some(({ problem }) => problem)
  return (
    <>
      <Button variant="ghost" size="sm" aria-label={filled > 0 ? text('lineDetailsFilled', { name, count: filled }) : text('lineDetailsOf', { name })} aria-haspopup="dialog" aria-invalid={refused || undefined} className={refused ? 'text-danger-text' : undefined} onClick={() => setOpen(true)}>
        {text('lineDetails')}
        {filled > 0 && <span className="text-muted-foreground">{filled}</span>}
      </Button>
      <ResponsiveDialog title={text('lineDetailsOf', { name })} open={open} onClose={() => setOpen(false)} actions={<Button variant="primary" onClick={() => setOpen(false)}>{text('lineDetailsDone')}</Button>}>
        <div className="flex flex-col gap-4">
          {fields.map(({ field, label, lineNumber: _, problem, ...editor }) => (
            <Field key={field.name} label={label} readOnly={editor.locked} {...(editor.hints?.help && { help: editor.hints.help })} {...(problem && { error: fieldMessage(field, label, problem) })}>
              <FieldEditor field={field} invalid={Boolean(problem)} {...editor} />
            </Field>
          ))}
        </div>
      </ResponsiveDialog>
    </>
  )
}

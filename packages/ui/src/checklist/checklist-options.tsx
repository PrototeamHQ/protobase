import { useId, useRef } from 'react'
import { messages } from '../locale/messages'
import { Checkbox } from '../primitives/checkbox'
import { useFieldControl } from '../primitives/field-control'
import type { checklistSelection } from './selection'

const text = messages('checklist')

type Props = {
  selection: ReturnType<typeof checklistSelection>
  onChange: (values: string[]) => void
  disabled?: boolean
  label?: string
}

/** The form holds every visible tick. Keep the person's previous selection only until they untick the first box. */
export const ChecklistOptions = ({ selection, onChange, disabled, label }: Props) => {
  const { ordered, covered, checked, toggle } = selection
  const previous = useRef<string[]>([])
  const descriptionId = useId()
  const { id, 'aria-describedby': describedBy, 'aria-invalid': invalid } = useFieldControl()
  return (
    <div id={id} role={label === undefined ? undefined : 'group'} aria-label={label} aria-describedby={describedBy} aria-invalid={invalid}
      className={label === undefined ? 'clear-both space-y-3' : 'space-y-3 text-sm [overflow-wrap:anywhere]'}>
      {ordered.map((choice, index) => {
        const { id, name, description, coversAll } = choice
        const fixed = covered && !coversAll
        const separate = coversAll && ordered.length > 1
        const hint = separate ? text('coversAll') : ''
        const details = [description, hint].filter(Boolean).join(' ')
        const detailId = `${descriptionId}-${index}`
        return (
          <label key={id} className={separate ? 'flex items-start gap-3 border-b pb-3' : 'flex items-start gap-3'}>
            <Checkbox checked={checked.has(String(id))} disabled={disabled || fixed} label={name} className="mt-0.5"
              describedBy={details ? detailId : undefined}
              onChange={() => {
                if (coversAll && !covered) previous.current = [...checked]
                onChange(toggle(choice, previous.current))
              }} />
            <span>
              {name}
              {details && <span id={detailId} className="block text-sm text-muted-foreground">{details}</span>}
            </span>
          </label>
        )
      })}
    </div>
  )
}

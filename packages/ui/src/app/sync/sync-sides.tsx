import { Choices } from '../../primitives/choices'
import { BeforeAfter, ChangeTitle, type ChangeRowProps } from '../history/change-row'
import { text } from './messages'
import type { Side } from './use-sides'

export type SideChange = ChangeRowProps & { side: Side }

/** Both changes of a field, each a card to choose whose value stays, that looks as the change does in a list of them. */
export const SyncSides = ({ name, changes, value, onChange }: { name: string; changes: readonly SideChange[]; value: Side | undefined; onChange: (side: Side) => void }) => (
  <Choices
    name={name}
    look="radio"
    label={text('valueKept')}
    value={value}
    onChange={onChange}
    options={changes.map(({ side, fields, ...change }) => ({
      value: side,
      label: <ChangeTitle {...change} />,
      description: fields.map((field) => (
        <span key={field.name} className="flex gap-4">
          <span>{field.label}</span>
          <span className="min-w-0 break-words text-foreground"><BeforeAfter before={field.before ?? ''} after={field.after} /></span>
        </span>
      )),
    }))}
  />
)

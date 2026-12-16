import { cn } from '../lib/cn'
import type { MentionOption } from './mention-groups'
import { text } from './messages'

export type PeopleListProps = {
  id: string
  /** The id of the option at `index`, which the box names as its active descendant. */
  optionId: (index: number) => string
  /** The groups, then the people, the `@` being typed lists. */
  options: readonly MentionOption[]
  active: number
  onActive: (index: number) => void
  onPick: (option: MentionOption) => void
  /** The search failed, which the list says instead of finding no one. */
  failed: boolean
  at: 'below' | 'above'
}

/** The groups and people a mention box offers for the `@` being typed, a group as its `@key` and label; a press keeps the focus in the box. */
export const PeopleList = ({ id, optionId, options, active, onActive, onPick, failed, at }: PeopleListProps) => (
  <ul
    id={id}
    role="listbox"
    aria-label={text('peopleToMention')}
    className={cn('absolute z-30 w-full max-w-sm rounded-md border bg-background py-1 shadow-pop', at === 'above' ? 'bottom-full mb-1' : 'mt-1')}
    onMouseDown={(event) => event.preventDefault()}
  >
    {options.map((option, index) => (
      <li
        key={option.kind === 'group' ? `@${option.group.key}` : option.user.id}
        id={optionId(index)}
        role="option"
        aria-selected={index === active}
        className={cn('cursor-pointer truncate px-3 py-1.5', index === active && 'bg-muted')}
        onMouseMove={() => index !== active && onActive(index)}
        onClick={() => onPick(option)}
      >
        {option.kind === 'group' ? (
          <>
            <span className="font-medium">@{option.group.key}</span> <span className="text-muted-foreground">{option.group.label}</span>
          </>
        ) : (
          option.user.name
        )}
      </li>
    ))}
    {options.length === 0 && <li className="px-3 py-1.5 text-muted-foreground">{failed ? text('couldNotSearch') : text('noOneFound')}</li>}
  </ul>
)

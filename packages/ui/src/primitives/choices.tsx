import type { ReactNode } from 'react'
import { cn } from '../lib/cn'
import { useDensity } from './density'

/** `pictures` draw under the label and description, such as screenshots of what the option makes. */
export type ChoiceOption<T extends string> = { value: T; label: ReactNode; description?: ReactNode; details?: string[]; pictures?: ReactNode; disabled?: boolean }

/**
 * `name` groups the radio buttons, so that the arrow keys move between them; `label` names the group for screen
 * readers; with `legend` the group is a fieldset whose legend shows `label`, which a screen reader calls a group, in place
 * of a radio group it names. A disabled option shows and cannot be chosen.
 */
export type ChoicesProps<T extends string> = { name: string; label?: string; options: Array<ChoiceOption<T>>; value: T | undefined; onChange: (value: T) => void; look?: 'outline' | 'radio' | 'ring'; legend?: boolean }

/**
 * One of a few options, each a card of its own row with a line that says what it means; the chosen one is outlined,
 * or with `look` `radio` each card shows its radio button before its name, which alone marks the chosen one; `ring`
 * shows the radio and rings the chosen card. Each line of a card's `details` is a line of its own under its description.
 */
export const Choices = <T extends string>({ name, label, options, value, onChange, look = 'outline', legend = false }: ChoicesProps<T>) =>
  look === 'radio' || look === 'ring' ? (
    <RadioCards name={name} {...(label !== undefined && { label })} options={options} value={value} onChange={onChange} ringed={look === 'ring'} legend={legend} />
  ) : (
  <Group label={label} legend={legend} className="flex flex-col gap-2">
    {options.map((option) => (
      <label
        key={option.value}
        className={cn(
          'block rounded-lg border p-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary',
          option.disabled ? 'cursor-default bg-background opacity-60' : option.value === value ? 'cursor-pointer border-primary bg-primary-soft' : 'cursor-pointer bg-background hover:bg-surface',
        )}
      >
        <input type="radio" name={name} value={option.value} checked={option.value === value} disabled={option.disabled} onChange={() => onChange(option.value)} className="sr-only" />
        <span className={cn('block font-medium', option.value === value && 'text-primary-text')}>{option.label}</span>
        {option.description && <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{option.description}</span>}
        <Details lines={option.details} />
        {option.pictures && <span className="mt-2 block">{option.pictures}</span>}
      </label>
    ))}
  </Group>
)

// The group around the cards: a radio group that `label` names, or with `legend` a fieldset whose legend shows it
const Group = ({ label, legend, className, children }: { label: string | undefined; legend: boolean; className: string; children: ReactNode }) =>
  legend ? (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1.5 font-medium text-foreground">{label}</legend>
      <div className={className}>{children}</div>
    </fieldset>
  ) : (
    <div role="radiogroup" aria-label={label} className={className}>
      {children}
    </div>
  )

// A card's lines under its description, each its own
const Details = ({ lines }: { lines: string[] | undefined }) =>
  lines && lines.length > 0 ? (
    <span className="mt-1 block">
      {lines.map((line, index) => (
        <span key={index} className="block break-words">
          {line}
        </span>
      ))}
    </span>
  ) : null

// Each card's radio before its name, the line under the name; the chosen card looks as the others but for its radio,
// or with `ringed` a ring around it
const RadioCards = <T extends string>({ name, label, options, value, onChange, ringed = false, legend = false }: Omit<ChoicesProps<T>, 'look'> & { ringed?: boolean }) => {
  // In a compact form, shorter cards closer together, and a smaller radio
  const compact = useDensity() === 'compact'
  return (
  <Group label={label} legend={legend} className={cn('flex flex-col', compact ? 'gap-2' : 'gap-3')}>
    {options.map((option) => (
      <label
        key={option.value}
        className={cn(
          'flex items-start gap-3 rounded-lg border bg-background has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary',
          option.disabled ? 'cursor-default opacity-60' : 'cursor-pointer hover:bg-surface',
          ringed && option.value === value && 'border-primary ring-2 ring-primary',
          compact ? 'px-4 py-3' : 'p-4',
        )}
      >
        <input type="radio" name={name} value={option.value} checked={option.value === value} disabled={option.disabled} onChange={() => onChange(option.value)} className={cn('mt-1 shrink-0 accent-primary', compact ? 'size-[13px]' : 'size-4')} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{option.label}</span>
          {option.description && <span className="mt-0.5 block text-muted-foreground">{option.description}</span>}
          <Details lines={option.details} />
          {option.pictures && <span className="mt-2 block">{option.pictures}</span>}
        </span>
      </label>
    ))}
  </Group>
)
}

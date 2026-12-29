import { Check, Minus } from 'lucide-react'
import { cn } from '../lib/cn'

export type CheckboxProps = { checked: boolean; indeterminate?: boolean; onChange?: (checked: boolean) => void; label?: string; describedBy?: string; disabled?: boolean; className?: string }

export const Checkbox = ({ checked, indeterminate, onChange, label, describedBy, disabled, className }: CheckboxProps) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={indeterminate ? 'mixed' : checked}
    aria-label={label}
    aria-describedby={describedBy}
    disabled={disabled}
    onClick={() => onChange?.(!checked)}
    className={cn(
      'relative inline-flex size-4 shrink-0 items-center justify-center rounded border transition-colors after:absolute after:-inset-1 after:content-[""] pointer-coarse:after:-inset-3.5',
      checked || indeterminate ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong bg-background',
      !disabled && !checked && !indeterminate && 'hover:border-faint-foreground',
      disabled && 'cursor-default opacity-60',
      className,
    )}
  >
    {indeterminate ? <Minus className="size-3" strokeWidth={3} /> : checked && <Check className="size-3" strokeWidth={3} />}
  </button>
)

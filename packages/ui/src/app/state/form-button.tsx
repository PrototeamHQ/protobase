import { Button, type ButtonProps } from '../../primitives/button'
import type { TextLines } from '@protobase/layout'
import { useHolds, useLine } from './state-reads'

type FormButtonProps = Omit<ButtonProps, 'disabled' | 'children'> & {
  /** Its words as lines, the first whose `when` holds, such as `@form.sending`'s; `fallback` when none holds. */
  lines?: TextLines
  fallback: string
  /** A condition while which it is held, such as `NOT @form.valid`. */
  disabledWhen?: string
  /** Held whatever its condition says, such as while a read it waits on reads. */
  held?: boolean
}

/**
 * A form's own button, drawn inside the form, so its words and its condition read the form's state, `@form.sending` or
 * `@form.valid`, and draw again when one they name changes.
 */
export const FormButton = ({ lines, fallback, disabledWhen, held = false, ...button }: FormButtonProps) => {
  const words = useLine(lines) ?? fallback
  const holds = useHolds(disabledWhen)
  return (
    <Button {...button} disabled={held || holds}>
      {words}
    </Button>
  )
}

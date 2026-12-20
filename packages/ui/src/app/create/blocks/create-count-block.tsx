import { useEffect, useRef, useState } from 'react'
import type { CreateCountProps } from '@protobase/layout'
import { Field } from '../../../record-view/field'
import { Input } from '../../../primitives/input'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { useCreateSession } from '../create-session'
import { useRecordForm } from '../record-form'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * How many records the create form makes at once, from 1 to `max`: a number to type, 1 to start with and again once it
 * is hidden, so a part a `Show` leaves out makes one record. A number out of range says so under it, and the form sends
 * nothing until it is in range.
 */
export const CreateCountBlock = ({ node }: BlockProps) => {
  const session = useCreateSession()
  const form = useRecordForm()
  const { name, label, max, help } = propsOf<CreateCountProps>(node)
  const set = session?.count?.set
  const value = session?.count?.value ?? 1
  // What is typed, which is how many as soon as it is typed, a number out of range included
  const [typed, setTyped] = useState(String(value))
  // How many while it shows, and 1 once a Show hides it: as it draws again, React's StrictMode included, it says the
  // number its box holds once more, so a count from the address stays
  const held = useRef(typed)
  held.current = typed
  useEffect(() => {
    set?.(held.current.trim() === '' ? Number.NaN : Number(held.current))
    return () => set?.(1)
  }, [set])
  if (!session?.count) return <Problem>{text('outsideCreate', { type: 'CreateCount' })}</Problem>
  const most = Number(max)
  const error = form?.problemOf?.(name)
  return (
    <Field name={name} label={shown(label) ?? name} required {...(shown(help) !== undefined && { help: shown(help) })} {...(error !== undefined && { error })}>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={most}
        step={1}
        value={typed}
        invalid={error !== undefined}
        onChange={(event) => {
          setTyped(event.target.value)
          set?.(event.target.value.trim() === '' ? Number.NaN : Number(event.target.value))
        }}
      />
    </Field>
  )
}

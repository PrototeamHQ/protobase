import { useEffect, useState } from 'react'
import type { CreateCountProps } from '@protobase/layout'
import { Field } from '../../../record-view/field'
import { Input } from '../../../primitives/input'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { useCreateSession } from '../create-session'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * How many records the create form makes at once, from 1 to `max`: a number to type, 1 to start with and again once it
 * is hidden, so a part a `Show` leaves out makes one record. A number out of range does not count.
 */
export const CreateCountBlock = ({ node }: BlockProps) => {
  const session = useCreateSession()
  const { name, label, max, help } = propsOf<CreateCountProps>(node)
  const set = session?.count?.set
  const value = session?.count?.value ?? 1
  // What is typed, which counts once it is a whole number in range; leaving the box shows the count it holds
  const [typed, setTyped] = useState(String(value))
  useEffect(() => () => set?.(1), [set])
  if (!session?.count) return <Problem>{text('outsideCreate', { type: 'CreateCount' })}</Problem>
  const most = Number(max)
  return (
    <Field name={name} label={shown(label) ?? name} required {...(shown(help) !== undefined && { help: shown(help) })}>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={most}
        step={1}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value)
          const count = Number(event.target.value)
          if (Number.isInteger(count) && count >= 1 && count <= most) set?.(count)
        }}
        onBlur={() => setTyped(String(value))}
      />
    </Field>
  )
}

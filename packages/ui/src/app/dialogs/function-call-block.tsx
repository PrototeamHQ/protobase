import { useEffect, useState } from 'react'
import { scopeValue, type FunctionCallProps } from '@protobase/layout'
import { flowBody } from '@protobase/schema/internal'
import { useResourceClient } from '../../data/api-provider'
import { Button } from '../../primitives/button'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { usePageParamValues } from '../pages/page-params'
import { Problem } from '../pages/problem'
import { RecordScope, useScopeStack, valueScopeOf } from '../pages/record-scope'
import { useFlowForm } from './flow-form'
import { failureErrors } from './form-errors'
import { text } from './messages'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isEmpty = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0)

/**
 * A `FunctionCall` block: a button that posts its body to an API function, filled from the form as it is then, a secret
 * input's value among it, such as a password that opens a session with another service. The answer is `@data.<name>`,
 * and its children draw in it once it answered; a refusal shows under the inputs it names. Pressing it again asks again.
 * It waits for the inputs it `needs`, empties those it `clears` once answered, and forgets its answer when one of those
 * it resets on changes. With `again`, once answered, its button gives way to one that starts over.
 */
export const FunctionCallBlock = ({ node, children, className }: BlockProps) => {
  const { name, function: called, label, help, body, needs = [], clears = [], resetOn = [], again } = propsOf<FunctionCallProps>(node)
  const form = useFlowForm()
  const stack = useScopeStack()
  const params = usePageParamValues()
  const resource = stack.find((frame) => 'model' in frame)?.model.name ?? ''
  const client = useResourceClient(resource)
  const [busy, setBusy] = useState(false)
  // A change of what its answer was for forgets the answer, and what went wrong with it
  const resetText = JSON.stringify(resetOn.map((input) => form?.values[input] ?? null))
  const [lastReset, setLastReset] = useState(resetText)
  useEffect(() => {
    if (resetText === lastReset || !form) return
    setLastReset(resetText)
    form.answered(name, undefined)
    form.readFailed(`call:${name}`, [])
  }, [resetText])
  if (!form) return <Problem>{text('outsideForm', { type: 'FunctionCall' })}</Problem>
  const read = `call:${name}`
  const answer = form.data[name]

  const press = async () => {
    setBusy(true)
    form.readFailed(read, [])
    const scope = { ...valueScopeOf(stack), params, form: form.values, data: form.data }
    const sent = flowBody(isObject(body) ? body : { ...form.values }, (path) => scopeValue(scope, path))
    await client.invoke<unknown>(String(called), { method: 'POST', body: sent }).then(
      (answered) => {
        form.answered(name, answered)
        for (const input of clears) form.choose(input, undefined)
      },
      (error: unknown) => form.readFailed(read, failureErrors(error)),
    )
    setBusy(false)
  }

  // Starting over forgets the answer and empties what it names, as before the first press
  const startOver = () => {
    form.answered(name, undefined)
    form.readFailed(read, [])
    for (const input of again?.clears ?? []) form.choose(input, undefined)
  }

  if (again && answer !== undefined) {
    return (
      <div className={className ?? 'flex flex-col gap-4'}>
        <RecordScope value={{ item: answer }}>{children}</RecordScope>
        <div>
          <Button type="button" variant="ghost" className="max-sm:min-h-11" onClick={startOver}>
            {again.label}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className={className ?? 'flex flex-col gap-4'}>
      <div className="flex flex-col items-start gap-1">
        <Button type="button" variant="secondary" loading={busy} disabled={needs.some((input) => isEmpty(form.values[input]))} onClick={() => void press()}>
          {String(label ?? '')}
        </Button>
        {typeof help === 'string' && <p className="text-muted-foreground">{help}</p>}
      </div>
      {answer !== undefined && <RecordScope value={{ item: answer }}>{children}</RecordScope>}
    </div>
  )
}

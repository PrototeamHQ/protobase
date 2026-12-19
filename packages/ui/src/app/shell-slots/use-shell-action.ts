import { useState } from 'react'
import type { ActionModel } from '@protobase/schema'
import { scopeValue } from '@protobase/layout'
import { flowBody } from '@protobase/schema/internal'
import { useClient } from '../../data/api-provider'
import { useToast } from '../../toasts'
import { flowParts, type FlowAnswers } from '../dialogs/flow-steps'
import { useFlowGo } from '../dialogs/flow-go'
import { text } from '../pages/messages'

const message = (error: unknown) => (error instanceof Error ? error.message : text('somethingWrong'))

/**
 * Runs one of the shell's flows, on no record: each call in turn, its body filled from what the calls before it
 * answered (`{{@data.<name>.<key>}}`), then its go step. A failure stops it and shows as an action's failure does; one
 * without a go step says it is done.
 */
export const useShellFlow = (action: ActionModel) => {
  const client = useClient()
  const goFlow = useFlowGo()
  const toast = useToast()
  const [running, setRunning] = useState(false)
  if (action.run?.kind !== 'flow') throw new Error(`The shell action "${action.name}" is no flow`)
  const { lead: calls, go } = flowParts(action.run.steps)

  const execute = async () => {
    let answers: FlowAnswers = { form: {}, data: {} }
    const lookup = (path: string) => scopeValue({ stack: [], form: answers.form, data: answers.data }, path)
    for (const step of calls) {
      const answer = await client.invoke(step.call, { method: 'POST', body: flowBody(step.body, lookup) })
      if (step.name !== undefined) answers = { ...answers, data: { ...answers.data, [step.name]: answer } }
    }
    if (go) goFlow(go, lookup)
    else toast.show({ state: 'success', title: text('done', { label: action.label }) })
  }

  const run = async () => {
    setRunning(true)
    await execute().catch((error: unknown) => toast.show({ state: 'error', title: text('failed', { label: action.label }), description: message(error) }))
    setRunning(false)
  }
  return { running, run }
}

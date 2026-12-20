import { fillAddressFrom, fillText, valueText } from '@protobase/schema/internal'
import { useToast } from '../../toasts'
import { useAppAddress } from '../use-app-address'
import type { CallStep } from './flow-steps'

/** A flow a failed call ended in the app's words, which its runner and its dialog end on without saying more. */
export class FlowEnded extends Error {
  constructor(readonly failure: unknown) {
    super('The flow ended on a failed call')
  }
}

type Failing = Extract<CallStep, { call: string }>

/**
 * How a call with `failed` that fails ends its flow: a notice of its words, its slots filled from what the flow holds,
 * over what the server said, with its link, and a `FlowEnded` the flow stops on. A call without `failed` fails as it is.
 */
export const useFlowEnding = () => {
  const toast = useToast()
  const { go } = useAppAddress()
  return (step: Failing, lookup: (path: string) => unknown, error: unknown): never => {
    const failed = step.failed
    if (!failed) throw error
    const to = failed.to && fillAddressFrom(failed.to, lookup)
    toast.show({
      state: 'error',
      title: fillText(failed.text, (path) => valueText(lookup(path))),
      ...(error instanceof Error && { description: error.message }),
      ...(to && failed.link !== undefined && { action: { label: failed.link, onClick: () => go(to) } }),
    })
    throw new FlowEnded(error)
  }
}

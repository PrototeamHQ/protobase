import { fillAddressFrom, fillText, valueText } from '@protobase/schema/internal'
import { useToast } from '../../toasts'
import { useAppAddress } from '../use-app-address'
import { StepUpDeclined } from '../step-up-prompt'
import { strongSignInMinutes } from '../strong-sign-in'
import type { CallStep } from './flow-steps'

/** A flow a failed call ended in the app's words, which its runner and its dialog end on without saying more. */
export class FlowEnded extends Error {
  constructor(readonly failure: unknown) {
    super('The flow ended on a failed call')
  }
}

/** A flow's failure as `@action.<name>.error` reads it: the server's own, not the wrapper of a call that ended the flow. */
export const reportedFailure = (error: unknown) => (error instanceof FlowEnded ? error.failure : error)

/** Whether a flow failed on `error`: not where the server first asks the person to confirm it's them, nor where they closed that question. */
export const isFlowFailure = (error: unknown) => !(error instanceof StepUpDeclined) && strongSignInMinutes(error) === undefined

type Failing = Extract<CallStep, { call: string }>

/**
 * How a call with `failed` that fails ends its flow: a notice of its words, its slots filled from what the flow holds,
 * over what the server said, with its link, and a `FlowEnded` the flow stops on. A call without `failed` fails as it is,
 * and so does one the server refused for want of a recent strong sign-in, so the person is asked to confirm it's them.
 */
export const useFlowEnding = () => {
  const toast = useToast()
  const { href, open } = useAppAddress()
  return (step: Failing, lookup: (path: string) => unknown, error: unknown): never => {
    const failed = step.failed
    if (!failed || strongSignInMinutes(error) !== undefined) throw error
    const to = failed.to && fillAddressFrom(failed.to, lookup)
    toast.show({
      state: 'error',
      title: fillText(failed.text, (path) => valueText(lookup(path))),
      ...(error instanceof Error && { description: error.message }),
      // A real link to where it leads, which a plain click opens in the app
      ...(to && failed.link !== undefined && { action: { label: failed.link, href: href(to), onNavigate: open } }),
    })
    throw new FlowEnded(error)
  }
}

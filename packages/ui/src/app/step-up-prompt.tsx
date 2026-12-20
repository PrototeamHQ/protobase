import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { Button } from '../primitives/button'
import { Dialog } from '../primitives/dialog'
import { ConfirmSignIn } from './confirm-sign-in'
import { text } from './confirm-sign-in-messages'
import { strongSignInMinutes } from './strong-sign-in'

// A call with no dialog open around it, such as a flow's first, that the server refuses for want of a recent strong
// sign-in asks the person to confirm it's them in a dialog of its own, over the page, then runs again.

/** Asks the person to confirm it's them for what `label` names; resolves whether they did. */
type Ask = (minutes: number, label: string) => Promise<boolean>

const StepUpContext = createContext<Ask | undefined>(undefined)

/** The refusal of a step-up the person closed, which ends what asked for it without saying it failed. */
export class StepUpDeclined extends Error {
  constructor() {
    super('The person did not confirm it was them')
    this.name = 'StepUpDeclined'
  }
}

/** Draws the dialog that asks the person to confirm it's them, for whatever inside it asks with `useStepUp`. */
export const StepUpPrompt = ({ children }: { children: ReactNode }) => {
  const [asking, setAsking] = useState<{ minutes: number; label: string; answer: (confirmed: boolean) => void }>()
  const ask = useCallback<Ask>((minutes, label) => new Promise((resolve) => setAsking({ minutes, label, answer: resolve })), [])
  const end = (confirmed: boolean) => {
    asking?.answer(confirmed)
    setAsking(undefined)
  }
  return (
    <StepUpContext.Provider value={ask}>
      {children}
      {asking && (
        <Dialog title={asking.label} onClose={() => end(false)} actions={<Button onClick={() => end(false)}>{text('cancel')}</Button>}>
          <ConfirmSignIn minutes={asking.minutes} purpose="change" onConfirmed={() => end(true)} />
        </Dialog>
      )}
    </StepUpContext.Provider>
  )
}

/** How a call asks the person to confirm it's them, or `undefined` outside the app. */
export const useStepUp = () => useContext(StepUpContext)

/**
 * Runs `call`, and once more after the person confirmed it's them when the server refused it for want of a recent strong
 * sign-in; throws `StepUpDeclined` when they did not, and any other refusal as it is.
 */
export const withStepUp = async <T,>(ask: Ask | undefined, label: string, call: () => Promise<T>): Promise<T> => {
  try {
    return await call()
  } catch (error) {
    const minutes = strongSignInMinutes(error)
    if (minutes === undefined || !ask) throw error
    if (!(await ask(minutes, label))) throw new StepUpDeclined()
    return call()
  }
}

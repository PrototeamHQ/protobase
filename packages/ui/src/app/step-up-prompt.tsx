import { createContext, useCallback, useContext, useMemo, useState, type ReactNode, type RefObject } from 'react'
import { useIsDesktop } from '../lib/use-media-query'
import { AnchoredAsk } from '../primitives/anchored-ask'
import { Button } from '../primitives/button'
import { Dialog } from '../primitives/dialog'
import { ConfirmSignIn } from './confirm-sign-in'
import { useAskAnchor } from './pages/ask-anchor'
import { text } from './confirm-sign-in-messages'
import { strongSignInMinutes } from './strong-sign-in'

// A call with no dialog open around it, such as a flow's first, that the server refuses for want of a recent strong
// sign-in asks the person to confirm it's them in a dialog of its own, over the page, then runs again; one whose button
// asks in a popover asks there, dropped from that button, on a wide screen.

/** Asks the person to confirm it's them for what `label` names, from `anchor` when it has one; resolves whether they did. */
type Ask = (minutes: number, label: string, anchor?: RefObject<HTMLElement | null>) => Promise<boolean>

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
  const [asking, setAsking] = useState<{ minutes: number; label: string; anchor?: RefObject<HTMLElement | null>; answer: (confirmed: boolean) => void }>()
  const desktop = useIsDesktop()
  const ask = useCallback<Ask>((minutes, label, anchor) => new Promise((resolve) => setAsking({ minutes, label, ...(anchor && { anchor }), answer: resolve })), [])
  const end = (confirmed: boolean) => {
    asking?.answer(confirmed)
    setAsking(undefined)
  }
  return (
    <StepUpContext.Provider value={ask}>
      {children}
      {asking?.anchor && desktop && (
        <AnchoredAsk anchor={asking.anchor} title={asking.label} onClose={() => end(false)} actions={<Button onClick={() => end(false)}>{text('cancel')}</Button>}>
          <ConfirmSignIn minutes={asking.minutes} purpose="change" onConfirmed={() => end(true)} />
        </AnchoredAsk>
      )}
      {asking && !(asking.anchor && desktop) && (
        <Dialog title={asking.label} onClose={() => end(false)} actions={<Button onClick={() => end(false)}>{text('cancel')}</Button>}>
          <ConfirmSignIn minutes={asking.minutes} purpose="change" onConfirmed={() => end(true)} />
        </Dialog>
      )}
    </StepUpContext.Provider>
  )
}

/** How a call asks the person to confirm it's them, or `undefined` outside the app. */
export const useStepUp = (): Ask | undefined => {
  const ask = useContext(StepUpContext)
  // An Action that asks in a popover asks for this too, dropped from its button
  const anchor = useAskAnchor()?.element
  return useMemo(() => (ask && anchor ? (minutes: number, label: string) => ask(minutes, label, anchor) : ask), [ask, anchor])
}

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

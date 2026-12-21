import { createContext, useContext, type RefObject } from 'react'

// Where an `Action` block that asks in a popover drops its flow's dialogs from: the element around its button, and the
// label of the button that keeps things as they are

/** `element` only for one that asks in a popover; `keep` names its button that keeps things as they are, in either. */
export type AskAnchor = { element?: RefObject<HTMLElement | null>; keep?: string; /** Asks in the button's place, as part of the page. */ inline?: boolean }

const AskAnchorContext = createContext<AskAnchor | undefined>(undefined)

export const AskAnchorProvider = AskAnchorContext.Provider

/** The anchor of the `Action` block around the button, when it asks in a popover. */
export const useAskAnchor = () => useContext(AskAnchorContext)

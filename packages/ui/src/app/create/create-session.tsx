import { createContext, useContext } from 'react'
import type { CreateFormFrameProps } from './create-record-form'

// The create page a `CreatePage` block draws: the resource it creates in, what its records are called, and the form's
// heading, buttons and failure, which the page around the tree owns.

export type CreateSession = Omit<CreateFormFrameProps, 'children' | 'title' | 'submit'> & {
  /** The page around the tree draws the form's heading and buttons itself, as a form template's does. */
  framed?: false
  /** The resource the page creates a record of. */
  resource: string
  /** The step the address shows, of a form in steps. */
  step?: string
  /** The path of a step, or of the first one without a name, which keeps what the address holds. */
  stepPath: (step?: string) => string
  /** Why the function that fills the defaults did not answer, when it did not. */
  defaultsFailure?: unknown
  /** How many records it makes at once, which a `CreateCount` asks for. */
  count?: { value: number; set: (count: number) => void }
  /** Which of its named `Details` are open or closed, which a page that keeps its answers keeps in its address; undefined for one it says nothing of. */
  opened?: { isOpen: (name: string) => boolean | undefined; set: (name: string, open: boolean) => void }
}

const CreateSessionContext = createContext<CreateSession | undefined>(undefined)

export const CreateSessionProvider = CreateSessionContext.Provider

/** The create page around a block, or `undefined` anywhere else. */
export const useCreateSession = () => useContext(CreateSessionContext)

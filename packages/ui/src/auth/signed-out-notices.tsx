import { createContext, useContext, type ReactNode } from 'react'
import { SignedOutActions } from '../app/signed-out-api'
import { ShellFlow } from '../app/shell-slots/shell-actions'
import { useAuth } from './auth-provider'
import type { ActionButton, NoticeLine } from './notice-lines'
import { useSignInNotices } from './sign-in-notices'

type Held = { notices: ReadonlyArray<NoticeLine & { everywhere?: boolean }>; actionButton: ActionButton }

const SignedOutNotices = createContext<Held | undefined>(undefined)

/** The sign-in page's notices that show, with the button their shell actions draw; none for someone signed in. */
export const useSignedOutNotices = () => useContext(SignedOutNotices)

/**
 * Makes the sign-in page's reads once for someone signed out or a visitor, and holds the notices that show for every
 * page they see: the sign-in step draws its own, and the frame of each page draws those shown `everywhere`.
 */
export const SignedOutNoticesProvider = ({ children }: { children: ReactNode }) => {
  const { state } = useAuth()
  if (state.kind !== 'signed-out' && state.kind !== 'visitor') return children
  return <ReadNotices>{children}</ReadNotices>
}

const ReadNotices = ({ children }: { children: ReactNode }) => {
  const { identity, signInOptions, readPublic } = useAuth()
  const notices = useSignInNotices(signInOptions, readPublic)
  const actionButton: ActionButton = (name, label) => {
    const action = signInOptions.actions?.find((each) => each.name === name)
    return action && <SignedOutActions options={signInOptions} appName={identity.appName ?? ''}><ShellFlow action={action} label={label} /></SignedOutActions>
  }
  return <SignedOutNotices.Provider value={{ notices, actionButton }}>{children}</SignedOutNotices.Provider>
}

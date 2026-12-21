import { createContext, useContext, type ComponentType, type ReactNode } from 'react'

// Client code the hosting platform's own build bundles into the shell, beside the admin app. It is no extension point of
// an app: apps ship no client code, and only the build of the shell takes this, from a module the platform names.

/** What the slot around the signed-out pages gets from the app. */
export type BeforeSignInProps = {
  /** What the app shows someone signed out: the sign-in page, or the app a visitor browses. */
  children: ReactNode
  /**
   * Enters the app with a session something other than the sign-in page started, such as an endpoint that traded a
   * one-time code for the session cookie: reads the session again and shows the app signed in. Resolves `false`, and
   * changes nothing, when there is no session.
   */
  signedIn: () => Promise<boolean>
  /** The query parameters of the page's address, such as a one-time code a link carries. */
  params: URLSearchParams
  /** Takes these query parameters, such as a used one-time code, out of the address, in place of it in the tab's history. */
  removeParams: (names: string[]) => void
}

/**
 * The bundled client code: `shellActions` drawn in the top bar, after the shell's own top bar tree, and `beforeSignIn`
 * drawn around the pages someone signed out sees.
 */
export type InternalClient = {
  shellActions?: ComponentType
  beforeSignIn?: ComponentType<BeforeSignInProps>
}

const InternalClientContext = createContext<InternalClient>({})

/** Gives the app the bundled client code; the shell's entry wraps the app in it. */
export const InternalClientProvider = InternalClientContext.Provider

/** The bundled client code, none outside an `InternalClientProvider`. */
export const useInternalClient = () => useContext(InternalClientContext)

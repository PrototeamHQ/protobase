import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

// Signing in comes back to the page the sign-in route's `next` names. That may be a path the server serves outside
// the app's routes, such as an identity provider's page that sent the person to sign in, which only a full page load
// reaches. The gate marks the path it comes back to, and the app loads it in full only when none of its routes holds it.

type SignInReturn = {
  /** The path below the base path, with its query, that signing in just came back to, until the app moves on. */
  path: string | undefined
  /** Marks the path signing in comes back to. */
  mark: (path: string) => void
}

const SignInReturnContext = createContext<SignInReturn | undefined>(undefined)

/** Holds the path signing in came back to for the app inside it. */
export const SignInReturnScope = ({ children }: { children: ReactNode }) => {
  const [path, setPath] = useState<string>()
  const mark = useCallback((next: string) => setPath(next), [])
  const value = useMemo(() => ({ path, mark }), [path, mark])
  return <SignInReturnContext.Provider value={value}>{children}</SignInReturnContext.Provider>
}

/** The path signing in came back to, and how to mark it; `undefined` outside the sign-in gate. */
export const useSignInReturn = () => useContext(SignInReturnContext)

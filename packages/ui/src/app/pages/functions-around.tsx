import { createContext, useContext, useMemo, type ReactNode } from 'react'

// The function reads around a block, innermost last, which a `Refresh` inside one reads again with what it holds, as it
// reads the record around it again: each by its name on the page, its function and the key its answer is kept by

export type FunctionAround = { name: string; called: string; queryKey: readonly unknown[] }

const FunctionsAroundContext = createContext<readonly FunctionAround[]>([])

/** Puts the function read `name`, which calls `called`, around its children, beside those further out. */
export const FunctionsAroundProvider = ({ name, called, queryKey, children }: FunctionAround & { children: ReactNode }) => {
  const outer = useContext(FunctionsAroundContext)
  const around = useMemo(() => [...outer, { name, called, queryKey }], [outer, name, called, queryKey])
  return <FunctionsAroundContext.Provider value={around}>{children}</FunctionsAroundContext.Provider>
}

/** The function reads around a block, innermost last. */
export const useFunctionsAround = () => useContext(FunctionsAroundContext)

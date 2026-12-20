import { createContext, useContext, useMemo, type ReactNode } from 'react'

// The functions of the function reads around a block, innermost last, which a `Refresh` inside one reads again with
// what it holds, as it reads the record around it again

const FunctionsAroundContext = createContext<readonly string[]>([])

/** Puts the function `called` reads around its children, beside those of the reads further out. */
export const FunctionsAroundProvider = ({ called, children }: { called: string; children: ReactNode }) => {
  const outer = useContext(FunctionsAroundContext)
  const around = useMemo(() => [...outer, called], [outer, called])
  return <FunctionsAroundContext.Provider value={around}>{children}</FunctionsAroundContext.Provider>
}

/** The functions of the function reads around a block. */
export const useFunctionsAround = () => useContext(FunctionsAroundContext)

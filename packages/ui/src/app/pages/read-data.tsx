import { createContext, useContext, useMemo, type ReactNode } from 'react'

// The answers of the function reads around a block outside a form, by name, which `@data.<name>` reads: the shell's
// reads around its trees and actions, and a page's `FunctionData` around what it holds.

const ReadDataContext = createContext<Readonly<Record<string, unknown>> | undefined>(undefined)

/** The answers of the function reads around a block, by name, or `undefined` where none is around it. */
export const useReadData = () => useContext(ReadDataContext)

/** Adds `answers` to the function reads' answers around its children; a nearer read of one name wins. */
export const ReadData = ({ answers, children }: { answers: Readonly<Record<string, unknown>>; children: ReactNode }) => {
  const around = useContext(ReadDataContext)
  const key = JSON.stringify(answers)
  const value = useMemo(() => ({ ...around, ...answers }), [around, key])
  return <ReadDataContext.Provider value={value}>{children}</ReadDataContext.Provider>
}

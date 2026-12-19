import { useQueries } from '@tanstack/react-query'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { ShellRead } from '@protobase/layout'
import { useClient } from '../../data/api-provider'
import { functionReadKey, queryText } from '../dialogs/flow-steps'

/** What the shell's function reads answered, by name; `loading` while one of them has not answered yet. */
export type ShellData = { data: Readonly<Record<string, unknown>>; loading: boolean }

const ShellDataContext = createContext<ShellData | undefined>(undefined)

/** The shell's function reads around a block of the shell, or `undefined` elsewhere. */
export const useShellData = () => useContext(ShellDataContext)

/**
 * Reads the shell's function reads as the reader, once for the page however many regions read them, and gives their
 * answers to the trees and actions inside as `@data.<name>`. A read that fails holds nothing, so what reads it holds for
 * nobody, as a comparison with a missing field.
 */
export const ShellDataProvider = ({ reads = {}, children }: { reads?: Readonly<Record<string, ShellRead>>; children: ReactNode }) => {
  const client = useClient()
  const entries = Object.entries(reads)
  const answers = useQueries({
    queries: entries.map(([, read]) => {
      const query = queryText(read.query ?? {})
      return { queryKey: functionReadKey('', read.function, query), queryFn: () => client.invoke<unknown>(read.function, { query }), retry: false }
    }),
  })
  const loading = answers.some((answer) => answer.isPending)
  const key = JSON.stringify(answers.map((answer) => answer.data))
  const data = useMemo(() => Object.fromEntries(entries.flatMap(([name], index) => (answers[index]?.data === undefined ? [] : [[name, answers[index]!.data]]))), [key])
  const value = useMemo(() => ({ data, loading }), [data, loading])
  return <ShellDataContext.Provider value={value}>{children}</ShellDataContext.Provider>
}

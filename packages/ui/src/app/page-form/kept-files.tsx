import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { FileInputProps } from '@protobase/layout'

// The files a page's form keeps from its `FileInput`s, which it posts after its call answered

/** A file a form keeps: what it is called, whether the form waits for it, and where it goes once the form is sent. */
export type KeptFile = { file: File | undefined; required: boolean; send?: FileInputProps['send'] }

type KeptFiles = { keep: (name: string, kept: KeptFile | undefined) => void }

const KeptFilesContext = createContext<KeptFiles | undefined>(undefined)

/** The kept files of the form around a `FileInput`, when it sits in a page's form. */
export const useKeptFiles = () => useContext(KeptFilesContext)

/** Each form's kept files, by input, and whether a required one is still missing. */
export const useKeptFileStore = () => {
  const [files, setFiles] = useState<ReadonlyMap<string, KeptFile>>(new Map())
  const keep = useCallback((name: string, kept: KeptFile | undefined) => {
    setFiles((current) => {
      const next = new Map(current)
      if (kept) next.set(name, kept)
      else next.delete(name)
      return next
    })
  }, [])
  const missing = [...files.values()].some((kept) => kept.required && kept.file === undefined)
  const value = useMemo(() => ({ keep }), [keep])
  return { files, missing, value }
}

export const KeptFilesProvider = ({ value, children }: { value: KeptFiles; children: ReactNode }) => <KeptFilesContext.Provider value={value}>{children}</KeptFilesContext.Provider>

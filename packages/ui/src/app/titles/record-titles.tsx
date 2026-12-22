import { createContext, useContext, type ReactNode } from 'react'
import { recordTitleOf, type RecordTitleOf } from './record-title-of'

const RecordTitleContext = createContext<RecordTitleOf>(recordTitleOf)

/** How the framework titles a record for the person reading it: a view's derived title, else its stored one. */
export const useRecordTitle = () => useContext(RecordTitleContext)

/** Titles records as the views say, which `useRecordTitle()` gives to whatever titles a record. */
export const RecordTitles = ({ children }: { children: ReactNode }) => <RecordTitleContext.Provider value={recordTitleOf}>{children}</RecordTitleContext.Provider>

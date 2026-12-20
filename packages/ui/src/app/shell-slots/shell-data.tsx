import type { ReactNode } from 'react'
import { ReadData } from '../pages/read-data'

/** Gives the shell's read answers (`useShellReads`) to the trees and actions inside as `@data.<name>`. */
export const ShellDataProvider = ({ answers, children }: { answers: Readonly<Record<string, unknown>>; children: ReactNode }) => <ReadData answers={answers}>{children}</ReadData>

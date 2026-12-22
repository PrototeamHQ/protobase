import type { ReactNode } from 'react'
import type { ActionModel } from '@protobase/schema'
import { PageActionsProvider } from '../pages/page-actions'
import { ReadData } from '../pages/read-data'

/**
 * Gives the shell's read answers (`useShellReads`) to the trees and actions inside as `@data.<name>`, and the shell's
 * own actions to its trees, whose `<Action name>`s place them, such as in a `Menu`.
 */
export const ShellDataProvider = ({ answers, actions, children }: { answers: Readonly<Record<string, unknown>>; actions?: readonly ActionModel[]; children: ReactNode }) => (
  <ReadData answers={answers}>
    <PageActionsProvider {...(actions && { actions })}>{children}</PageActionsProvider>
  </ReadData>
)

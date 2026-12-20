import { createContext, useContext, type ReactNode } from 'react'
import type { ActionModel } from '@protobase/schema'

// A composed page's own actions, as `/meta` gave them to the user, which its `<Action name>`s on no record place.

const PageActionsContext = createContext<readonly ActionModel[]>([])

/** The page's own action named `name`, or `undefined` where the page has none of that name. */
export const usePageAction = (name: string) => useContext(PageActionsContext).find((action) => action.name === name)

/** Gives the page's own actions to the blocks of its tree. */
export const PageActionsProvider = ({ actions = [], children }: { actions?: readonly ActionModel[]; children: ReactNode }) => (
  <PageActionsContext.Provider value={actions}>{children}</PageActionsContext.Provider>
)

import { createContext, useContext } from 'react'

const InSidebarRowContext = createContext(false)

/**
 * Says the blocks inside draw in a sidebar row (`nav.recent.row`): inside the row's link, on one line, so a `Field`
 * shows its value alone, as its field type's `row` part or as plain text, with no label and no link of its own.
 */
export const InSidebarRow = InSidebarRowContext.Provider

/** Whether the block draws in a sidebar row. */
export const useInSidebarRow = () => useContext(InSidebarRowContext)

import { createContext, useContext, type ReactElement } from 'react'
import { createPortal } from 'react-dom'

/** The list of the menu around a block while it is open, `null` while it is closed, and how to close it. */
type MenuItems = { list: HTMLElement | null; close: () => void }

const MenuItemsContext = createContext<MenuItems | undefined>(undefined)

export const MenuItemsProvider = MenuItemsContext.Provider

/**
 * The menu a `Link` or an `Action` is an item of, when it sits in a `Menu`. The block stays where the tree has it, so
 * an action's dialog stays open after the menu closes; only its item is drawn in the menu's list, while it is open.
 */
export const useMenuItems = () => useContext(MenuItemsContext)

/** `item`, the block's menu item, in the menu's list while it is open, closing it when chosen; nothing while it is closed. */
export const inMenu = (menu: MenuItems, item: ReactElement) =>
  menu.list
    ? createPortal(
        <li role="none" onClick={menu.close}>
          {item}
        </li>,
        menu.list,
      )
    : null

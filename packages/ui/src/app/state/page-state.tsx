import { useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { useThemeIfAny } from '../../theme/theme-provider'
import { createActionRuns } from './action-runs'
import { createReadStates } from './read-states'
import { createStateStore, type OwnStateStore } from './state-store'
import { StateStoresProvider, useStateStores } from './state-stores'

type DialogState = { open: boolean; count: number }

/**
 * The state stores of one drawn tree, a page's with the dialogs it opens: its actions' runs (`@action`), its named
 * reads (`@read`), whether a dialog is open over it (`@dialog`) and the theme (`@theme`).
 */
export const PageStateStores = ({ children }: { children: ReactNode }) => {
  // The outermost tree's stores serve every tree inside it, a dialog's included
  const around = useStateStores().action !== undefined
  return around ? <>{children}</> : <OwnPageStateStores>{children}</OwnPageStateStores>
}

const OwnPageStateStores = ({ children }: { children: ReactNode }) => {
  const [action] = useState(createActionRuns)
  const [read] = useState(createReadStates)
  const [dialog] = useState(() => createStateStore<DialogState>({ open: false, count: 0 }))
  const [theme] = useState(() => createStateStore({ dark: false }))
  const drawn = useThemeIfAny()?.theme
  useLayoutEffect(() => {
    if (theme.current().dark !== (drawn === 'dark')) theme.set({ dark: drawn === 'dark' })
  }, [theme, drawn])
  const stores = useMemo(() => ({ action, read, dialog, theme }), [action, read, dialog, theme])
  return <StateStoresProvider stores={stores}>{children}</StateStoresProvider>
}

/** Counts a dialog open over the page while it draws, which `@dialog.open` reads. */
export const useDialogOpen = () => {
  const store = useStateStores().dialog as OwnStateStore<DialogState> | undefined
  useLayoutEffect(() => {
    if (!store) return
    const change = (by: number) => store.update(({ count }) => ({ count: count + by, open: count + by > 0 }))
    change(1)
    return () => change(-1)
  }, [store])
}

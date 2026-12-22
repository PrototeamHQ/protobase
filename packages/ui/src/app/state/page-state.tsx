import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { useThemeIfAny } from '../../theme/theme-provider'
import { createActionRuns } from './action-runs'
import { createReadStates } from './read-states'
import { createStateStore, type OwnStateStore } from './state-store'
import { StateStoresProvider, useStateStores } from './state-stores'

type DialogState = { open: boolean; count: number }

/** Whether each `Open` of the page is open, by its name, which `@open.<name>` reads. */
type OpenStates = Readonly<Record<string, boolean>>

/**
 * The state stores of one drawn tree, a page's with the dialogs it opens: its actions' runs (`@action`), its named
 * reads (`@read`), its reveals (`@reveal`) and opens (`@open`), whether a dialog is open over it (`@dialog`) and the
 * theme (`@theme`). The outermost tree's stores serve every tree inside it, a dialog's included, and they go with it, so
 * a page opened again starts with none of its runs.
 */
export const PageStateStores = ({ children }: { children: ReactNode }) => {
  const around = useStateStores().action !== undefined
  return around ? <>{children}</> : <OwnPageStateStores>{children}</OwnPageStateStores>
}

const OwnPageStateStores = ({ children }: { children: ReactNode }) => {
  const [action] = useState(createActionRuns)
  const [read] = useState(createReadStates)
  const [dialog] = useState(() => createStateStore<DialogState>({ open: false, count: 0 }))
  const [reveal] = useState(() => createStateStore<Readonly<Record<string, { shown: boolean }>>>({}))
  const [open] = useState(() => createStateStore<OpenStates>({}))
  const [theme] = useState(() => createStateStore({ dark: false }))
  const drawn = useThemeIfAny()?.theme
  useLayoutEffect(() => {
    if (theme.current().dark !== (drawn === 'dark')) theme.set({ dark: drawn === 'dark' })
  }, [theme, drawn])
  const stores = useMemo(() => ({ action, read, reveal, open, dialog, theme }), [action, read, reveal, open, dialog, theme])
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

/** Tells the page whether the `Reveal` of `name` shows its secret now, which `@reveal.<name>.shown` reads. */
export const useReportReveal = (name: string, shown: boolean) => {
  const store = useStateStores().reveal as OwnStateStore<Readonly<Record<string, { shown: boolean }>>> | undefined
  useLayoutEffect(() => {
    if (store?.current()[name]?.shown === shown) return
    store?.update((reveals) => ({ ...reveals, [name]: { shown } }))
  }, [store, name, shown])
}

/** Opens or closes the page's `Open` of `name`, which `@open.<name>` reads, such as a form shown in place of its link. */
export const useSetOpen = () => {
  const store = useStateStores().open as OwnStateStore<OpenStates> | undefined
  return useCallback((name: string, open: boolean) => store?.update((states) => ({ ...states, [name]: open })), [store])
}

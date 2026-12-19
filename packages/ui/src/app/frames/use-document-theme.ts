import { useSyncExternalStore } from 'react'

const read = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')

const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}

/** The theme the app's page draws in, light or dark, as its root's `data-theme` says, kept as it changes. */
export const useDocumentTheme = () => useSyncExternalStore(subscribe, read, () => 'light' as const)

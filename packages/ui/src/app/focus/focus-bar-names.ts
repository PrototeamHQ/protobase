import { createContext, useContext, useEffect, useState } from 'react'

// The declared actions a focus tree's `FocusActions` blocks name, which the record's focus page shows by name in its
// bar. Each block adds its names while it is drawn, so one under a `Show` that does not hold names none.

type Register = (names: readonly string[]) => () => void

export const FocusBarNamesContext = createContext<Register | undefined>(undefined)

/** The names the drawn `FocusActions` hold, and the function the context hands them, for the focus page that owns the bar. */
export const useFocusBarNamesState = () => {
  const [held, setHeld] = useState<ReadonlyArray<readonly string[]>>([])
  const [register] = useState<Register>(() => (names: readonly string[]) => {
    setHeld((current) => [...current, names])
    return () => setHeld((current) => current.filter((each) => each !== names))
  })
  return { names: new Set(held.flat()), register }
}

/** Adds `names` to the focus page's bar while the caller is drawn; nothing outside a record's focus page. */
export const useFocusBarNames = (names: readonly string[]) => {
  const register = useContext(FocusBarNamesContext)
  const key = names.join('\u0000')
  useEffect(() => register?.(key === '' ? [] : key.split('\u0000')), [register, key])
}

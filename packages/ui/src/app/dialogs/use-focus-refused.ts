import { useLayoutEffect, useState } from 'react'

/**
 * Moves the focus to the first input of a form that a check refused, as the browser's own check does. It moves in the
 * same update that marks the input: a frame later, someone already typing would have the focus taken from under them.
 * `formOf` finds the form once that update is drawn, as it may draw another one.
 */
export const useFocusRefused = () => {
  const [refused, setRefused] = useState<{ formOf: () => HTMLElement | null }>()
  useLayoutEffect(() => {
    refused?.formOf()?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refused])
  return (formOf: () => HTMLElement | null) => setRefused({ formOf })
}

import { useLayoutEffect, useState } from 'react'

/**
 * Moves the focus to the first input of a form that a check refused, as the browser's own check does. It moves in the
 * same update that marks the input: a frame later, someone already typing would have the focus taken from under them.
 */
export const useFocusRefused = () => {
  const [refused, setRefused] = useState<{ form: HTMLElement | null }>()
  useLayoutEffect(() => {
    refused?.form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refused])
  return (form: HTMLElement | null) => setRefused({ form })
}

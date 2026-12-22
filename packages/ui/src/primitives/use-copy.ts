import { useEffect, useState } from 'react'

/**
 * Copies a value to the clipboard: `copied` is `yes` for a moment after it did, and `refused` once the browser refused,
 * such as on a page that is not https or without the permission, which stays until the next try.
 */
export const useCopy = (value: string) => {
  const [copied, setCopied] = useState<'yes' | 'refused'>()
  useEffect(() => {
    if (copied !== 'yes') return
    const timer = setTimeout(() => setCopied(undefined), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = () => {
    // A page that is not a secure context has no clipboard at all.
    if (!navigator.clipboard) return setCopied('refused')
    void navigator.clipboard.writeText(value).then(
      () => setCopied('yes'),
      (failure: unknown) => {
        if (!(failure instanceof DOMException)) throw failure
        setCopied('refused')
      },
    )
  }
  return { copied, copy }
}

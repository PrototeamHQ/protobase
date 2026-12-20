import { createContext, useContext, useState } from 'react'
import type { DetailsProps, SummaryProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { useCreateSession } from '../../create/create-session'
import { usePageParamsIfAny } from '../page-params'
import { propsOf, type BlockProps } from './block-props'

// Whether the `Details` around a `Summary` is open, for the text it shows then
const OpenContext = createContext(false)

/**
 * HTML's <details>: the browser opens and closes it on a click of its summary, with no script. With `name`, whether it
 * is open goes into the page's address: a create page's kept answers, or a composed page's parameters.
 */
export const DetailsBlock = ({ node, children, className }: BlockProps) => {
  const { open, name } = propsOf<DetailsProps>(node)
  const session = useCreateSession()
  const params = usePageParamsIfAny()
  const kept = name === undefined ? undefined : session?.opened ? session.opened.isOpen(name) : params ? params.given[name] === 'true' : undefined
  const [shown, setShown] = useState(kept ?? open === true)
  const toggle = (now: boolean) => {
    if (now === shown) return
    setShown(now)
    if (name === undefined) return
    if (session?.opened) return session.opened.set(name, now)
    params?.replace({ [name]: now ? 'true' : undefined })
  }
  return (
    <details open={shown} onToggle={(event) => toggle(event.currentTarget.open)} className={cn('[&[open]>summary]:mb-2', className)}>
      <OpenContext.Provider value={shown}>{children}</OpenContext.Provider>
    </details>
  )
}

/** The line of a `Details` that is always shown, which opens and closes it; its `openText` while it is open. */
export const SummaryBlock = ({ node, children, className }: BlockProps) => {
  const { openText } = propsOf<SummaryProps>(node)
  const open = useContext(OpenContext)
  return <summary className={cn('cursor-pointer font-medium', className)}>{open && openText !== undefined ? openText : children}</summary>
}

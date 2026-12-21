import { createContext, useContext, useState, type ReactNode } from 'react'
import type { DetailsProps, SummaryProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { useCreateSession } from '../../create/create-session'
import { useInComposedPage, usePageParamsIfAny } from '../page-params'
import { propsOf, type BlockProps } from './block-props'
import { keptOpen } from './kept-open'

// Whether the `Details` around a `Summary` is open, for the text it shows then
const OpenContext = createContext(false)

// `open` is undefined while the address says nothing of it, so it starts as the tree says
type Kept = { open: boolean | undefined; set: (open: boolean) => void }

// HTML's <details>, open as `kept` says when the address keeps it, else as the browser leaves it
const Shown = ({ start, kept, className, children }: { start: boolean; kept?: Kept; className?: string; children: ReactNode }) => {
  const [shown, setShown] = useState(kept?.open ?? start)
  const toggle = (now: boolean) => {
    if (now === shown) return
    setShown(now)
    kept?.set(now)
  }
  return (
    <details open={shown} onToggle={(event) => toggle(event.currentTarget.open)} className={cn('[&[open]>summary]:mb-2', className)}>
      <OpenContext.Provider value={shown}>{children}</OpenContext.Provider>
    </details>
  )
}

// One a composed page's address keeps, as one of its parameters
const InPage = ({ name, start, className, children }: { name: string; start: boolean; className?: string; children: ReactNode }) => {
  const params = usePageParamsIfAny()!
  return (
    <Shown start={start} kept={{ open: keptOpen(params.given[name]), set: (open) => params.replace({ [name]: open === start ? undefined : String(open) }) }} {...(className !== undefined && { className })}>
      {children}
    </Shown>
  )
}

/**
 * HTML's <details>: the browser opens and closes it on a click of its summary, with no script. With `name`, whether it
 * is open goes into the page's address: a create page's kept answers, or a composed page's parameters.
 */
export const DetailsBlock = ({ node, children, className }: BlockProps) => {
  const { open, name } = propsOf<DetailsProps>(node)
  const session = useCreateSession()
  const inPage = useInComposedPage()
  const start = open === true
  const style = className !== undefined ? { className } : {}
  if (name !== undefined && session?.opened) {
    const opened = session.opened
    return <Shown start={start} kept={{ open: opened.isOpen(name), set: (now) => opened.set(name, now) }} {...style}>{children}</Shown>
  }
  if (name !== undefined && inPage) return <InPage name={name} start={start} {...style}>{children}</InPage>
  return <Shown start={start} {...style}>{children}</Shown>
}

/** The line of a `Details` that is always shown, which opens and closes it; its `openText` while it is open. */
export const SummaryBlock = ({ node, children, className }: BlockProps) => {
  const { openText } = propsOf<SummaryProps>(node)
  const open = useContext(OpenContext)
  return <summary className={cn('cursor-pointer font-medium', className)}>{open && openText !== undefined ? openText : children}</summary>
}

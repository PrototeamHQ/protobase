import { fillAddressFrom, goTarget, goText } from '@protobase/schema/internal'
import { useAppAddress } from '../use-app-address'
import { text } from '../pages/messages'
import type { GoStep } from './flow-steps'
import { useLoadPage } from './reload-page'

/** Opens `href` in a new tab that gets neither the app's window nor its address. */
const newTab = (href: string) => window.open(href, '_blank', 'noopener,noreferrer')

/** A place a go step led to that is none it may go to, in the app's words, with which nothing opened. */
export class GoRefused extends Error {}

/**
 * Goes where a flow's go step says, its slots read through `lookup`: an address in the app, or a URL that turns out an
 * `https:` or `mailto:` one, left for in place, or a path of the app, which the router follows; with `newTab`, in a new tab. Any
 * other place, such as a `javascript:` URL a call answered, is refused with a `GoRefused` and nothing opens.
 */
export const useFlowGo = () => {
  const { go, href, open } = useAppAddress()
  const load = useLoadPage()
  return (step: GoStep, lookup: (path: string) => unknown) => {
    // In place of this page in the history, where the page is scrolled, as the page's own address changing
    const inPlace = step.replace === true ? { replace: true, keepScroll: true } : undefined
    if (typeof step.go !== 'string') {
      const to = fillAddressFrom(step.go, lookup)
      if (step.newTab) newTab(href(to))
      // A place loaded in full, as the browser loads a new address, for a page that reads the session once
      else if (step.reload) load(href(to), step.replace === true)
      else go(to, inPlace)
      return
    }
    const target = goTarget(goText(step.go, lookup), { mail: true })
    if (!target) throw new GoRefused(text('goRefused'))
    if ('path' in target) {
      if (step.newTab) newTab(target.path)
      else if (step.reload) load(target.path, step.replace === true)
      else open(target.path, inPlace)
      return
    }
    if (step.newTab) newTab(target.url)
    else window.location.assign(target.url)
  }
}

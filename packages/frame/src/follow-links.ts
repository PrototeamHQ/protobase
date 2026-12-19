import type { FrameDestination } from './protocol'

type Follow = (destination: FrameDestination, newTab: boolean) => void

/**
 * Follows the links whose addresses the host built (`links`): a click on an `<a href>` with one of `known`'s
 * addresses asks the host to go there, in place for a plain click, in a new tab for a middle or modified one. The
 * link keeps its real address, so the browser's link preview, copy link and open in new tab show and use it. Returns a
 * function that stops following.
 */
export const followLinks = (known: ReadonlyMap<string, FrameDestination>, follow: Follow, root: Pick<Document, 'addEventListener' | 'removeEventListener'> = document) => {
  const clicked = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button > 1) return
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
    const destination = anchor instanceof HTMLAnchorElement ? known.get(anchor.href) : undefined
    if (!destination) return
    event.preventDefault()
    follow(destination, event.button === 1 || event.metaKey || event.ctrlKey || event.shiftKey)
  }
  root.addEventListener('click', clicked as EventListener)
  root.addEventListener('auxclick', clicked as EventListener)
  return () => {
    root.removeEventListener('click', clicked as EventListener)
    root.removeEventListener('auxclick', clicked as EventListener)
  }
}

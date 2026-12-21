import { useMemo } from 'react'
import type { FrameDestination, FrameRequest } from '@protobase/frame/protocol'
import { useAdminMeta } from '../meta-gate'
import { openLink } from '../pages/action-href'
import { useAppAddress } from '../use-app-address'
import { followedDestination } from './frame-destination'

/**
 * Where a frame asks to go, as a link of the app goes: `navigate` follows it, an address of the app in place or in a
 * new tab and a web link in a new tab, and is false for a destination the app cannot follow; `href` is the whole
 * address a link to it shows, for the frame's own `<a href>`, or `undefined` for one it cannot follow.
 */
export const useFrameNavigate = () => {
  const { resources, pages } = useAdminMeta()
  const { go, href } = useAppAddress()
  const pageNames = useMemo(() => new Set(Object.keys(pages)), [pages])
  const followed = (destination: FrameDestination) => followedDestination(destination, { models: resources, pages: pageNames })
  return {
    navigate: (request: Extract<FrameRequest, { kind: 'navigate' }>) => {
      const to = followed(request)
      if (!to) return false
      if (to.kind === 'href') openLink(to.href)
      else if (request.newTab) window.open(href(to.to), '_blank', 'noopener')
      else go(to.to)
      return true
    },
    href: (destination: FrameDestination) => {
      const to = followed(destination)
      if (!to) return
      // In the browser's own form, as an anchor reports its `href`, so the frame finds the link it clicks by it
      return new URL(to.kind === 'href' ? to.href : href(to.to), window.location.href).href
    },
  }
}

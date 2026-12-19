import { useMemo } from 'react'
import type { FrameRequest } from '@protobase/frame/protocol'
import { useAdminMeta } from '../meta-gate'
import { openLink } from '../pages/action-href'
import { useAppAddress } from '../use-app-address'
import { followedDestination } from './frame-destination'

/**
 * Follows where a frame asks to go, as a link of the app would: an address of the app in place or in a new tab, a web
 * link in a new tab. Resolves false for a destination the app cannot follow.
 */
export const useFrameNavigate = () => {
  const { resources, pages } = useAdminMeta()
  const { go, href } = useAppAddress()
  const pageNames = useMemo(() => new Set(Object.keys(pages)), [pages])
  return (request: Extract<FrameRequest, { kind: 'navigate' }>) => {
    const followed = followedDestination(request, { models: resources, pages: pageNames })
    if (!followed) return false
    if (followed.kind === 'href') openLink(followed.href)
    else if (request.newTab) window.open(href(followed.to), '_blank', 'noopener')
    else go(followed.to)
    return true
  }
}

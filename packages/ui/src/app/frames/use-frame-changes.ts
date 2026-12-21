import { useEffect, useRef } from 'react'
import type { FrameChange } from '@protobase/frame/protocol'
import { useFollowLive } from '../../data/use-follow-live'
import { useAdminMeta } from '../meta-gate'

/** The resources of those a frame declares that the page follows: the live ones of the caller's meta, as text to compare. */
export const followedChanges = (declared: readonly string[] | undefined, resources: Record<string, { live?: unknown }>) =>
  (declared ?? []).filter((name) => resources[name]?.live).sort().join(',')

/**
 * Passes on to a running frame the changes of the live resources it declares (`changes`), as the page hears them:
 * which record changed and how. Only resources the caller's meta has as live are followed, so the frame hears of
 * nothing they cannot read, and nothing while `running` is false.
 */
export const useFrameChanges = (declared: readonly string[] | undefined, running: boolean, send: (changes: FrameChange[]) => void) => {
  const { resources } = useAdminMeta()
  const followLive = useFollowLive()
  const latest = useRef(send)
  latest.current = send
  const followed = followedChanges(declared, resources)

  useEffect(() => {
    if (!running || !followed) return
    return followLive({ resources: followed.split(','), onChanges: (changes) => latest.current(changes) })
  }, [running, followed, followLive])
}

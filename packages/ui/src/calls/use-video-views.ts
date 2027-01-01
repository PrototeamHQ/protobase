import { createContext, useCallback, useEffect, useReducer, useRef } from 'react'
import type { Call, CallTrack } from '@protobase/client/calls'

export const VideoElements = createContext<((track: MediaStreamTrack, element: HTMLVideoElement) => () => void) | undefined>(undefined)

/** After the tiles mount, follow the visible ones and pause even videos that never got a tile. */
export const useVideoViews = (call: Call | undefined, tracks: readonly CallTrack[], resuming: boolean, watchView: typeof import('@protobase/client/calls').watchView | undefined) => {
  const elements = useRef(new Map<MediaStreamTrack, HTMLVideoElement>())
  const watching = useRef(new Map<string, { element?: HTMLVideoElement; stop?: () => void }>())
  useEffect(() => () => {
    for (const entry of watching.current.values()) entry.stop?.()
    watching.current.clear()
  }, [call, resuming])
  useEffect(() => {
    if (!call || !watchView || resuming) return
    const current = new Set<string>()
    for (const { sid, kind, track } of tracks) {
      if (kind !== 'video' || !track) continue
      current.add(sid)
      const element = elements.current.get(track)
      const before = watching.current.get(sid)
      if (before && before.element === element) continue
      before?.stop?.()
      if (!element) call.view([sid], 'hidden')
      watching.current.set(sid, element ? { element, stop: watchView(call, sid, element) } : {})
    }
    for (const [sid, entry] of watching.current) {
      if (current.has(sid)) continue
      entry.stop?.()
      watching.current.delete(sid)
    }
  })
  // The stage can change layout without a render of the call view. Reconcile once React
  // has detached the old tiles and mounted their replacements in that commit.
  const [, reconcile] = useReducer((version: number) => version + 1, 0)
  return useCallback((track: MediaStreamTrack, element: HTMLVideoElement) => {
    elements.current.set(track, element)
    reconcile()
    return () => {
      if (elements.current.get(track) !== element) return
      elements.current.delete(track)
      reconcile()
    }
  }, [])
}

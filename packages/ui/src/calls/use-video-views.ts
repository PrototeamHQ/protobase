import { createContext, useEffect, useRef } from 'react'
import { watchView, type Call, type CallTrack } from '@protobase/client/calls'

export const VideoElements = createContext<Map<MediaStreamTrack, HTMLVideoElement> | undefined>(undefined)

/** After the tiles mount, follow the visible ones and pause even videos that never got a tile. */
export const useVideoViews = (call: Call | undefined, tracks: readonly CallTrack[], resuming: boolean) => {
  const elements = useRef(new Map<MediaStreamTrack, HTMLVideoElement>())
  const watching = useRef(new Map<string, { element?: HTMLVideoElement; stop?: () => void }>())
  useEffect(() => () => {
    for (const entry of watching.current.values()) entry.stop?.()
    watching.current.clear()
  }, [call, resuming])
  useEffect(() => {
    if (!call || resuming) return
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
  return elements.current
}

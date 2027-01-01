import { useEffect, useRef, useState, type RefObject } from 'react'
import { loadCodeReader } from './code-reader'
import { newCodes, type InView } from './new-codes'
import { openCamera } from './open-camera'

/** How long it waits between two pictures, in milliseconds: quick enough to feel at once, and easy on a phone's battery. */
const between = 150

export type ScannerState = 'starting' | 'looking' | 'blocked' | 'none'

/** Shows the camera in `video` while mounted, and calls `onCode` for each code held before it. The camera goes off with it. */
export const useCodeScanner = (video: RefObject<HTMLVideoElement | null>, onCode: (code: string) => void): ScannerState => {
  const [state, setState] = useState<ScannerState>('starting')
  const [failure, setFailure] = useState<{ error: unknown }>()
  const found = useRef(onCode)
  found.current = onCode
  useEffect(() => {
    let over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let stop = () => {}
    const run = async () => {
      const camera = await openCamera()
      if ('missing' in camera) return over ? undefined : setState(camera.missing)
      stop = () => camera.stream.getTracks().forEach((track) => track.stop())
      const shown = video.current
      if (over || !shown) return stop()
      shown.srcObject = camera.stream
      const read = await loadCodeReader()
      if (over) return
      setState('looking')
      let inView: InView = new Map()
      const look = async () => {
        const seen = shown.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? await read(shown) : []
        if (over) return
        const next = newCodes(inView, seen, Date.now())
        inView = next.inView
        for (const code of next.fresh) found.current(code)
        timer = setTimeout(() => void look().catch(fail), between)
      }
      await look()
    }
    const fail = (error: unknown) => {
      if (!over) setFailure({ error })
    }
    void run().catch(fail)
    return () => {
      over = true
      clearTimeout(timer)
      stop()
    }
  }, [video])
  if (failure) throw failure.error
  return state
}

// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Call, CallTrack } from '@protobase/client/calls'
import { VideoElements, useVideoViews } from './use-video-views'
import { TrackAudio, TrackVideo } from './track-media'
import { useCallDevices } from './use-call-devices'

it('returns the picker and playback to the default output when a speaker refuses the switch', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('MediaStream', class {})
  const container = document.createElement('div')
  const root = createRoot(container)
  const track = { kind: 'audio' } as MediaStreamTrack
  let choices: ReturnType<typeof useCallDevices>
  const Player = () => {
    choices = useCallDevices(undefined, undefined, async () => {})
    return <TrackAudio track={track} speaker={choices.speaker} onSpeakerError={choices.speakerFailed} />
  }
  try {
    await act(async () => root.render(<Player />))
    const audio = container.querySelector('audio')!
    let sink = ''
    Object.defineProperty(audio, 'sinkId', { get: () => sink })
    audio.setSinkId = async (id) => {
      if (id === 'missing') throw new Error('Output unavailable')
      sink = id
    }
    await act(async () => choices.select('speaker', 'headset'))
    expect(sink).toBe('headset')
    await act(async () => choices.select('speaker', 'missing'))
    expect(sink).toBe('')
    expect(choices!.speaker).toBe('')
    expect(choices!.failed).toBe(true)
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('moves the watcher when the stage alone remounts a tile and pauses a removed tile', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('MediaStream', class {})
  const container = document.createElement('div')
  const root = createRoot(container)
  const track = { kind: 'video' } as MediaStreamTrack
  const tracks = [{ kind: 'video', sid: 'cam', track }] as CallTrack[]
  const view = vi.fn()
  const call = { view } as unknown as Call
  const stop = vi.fn()
  const watch = vi.fn((_call: Pick<Call, 'view'>, _sid: string, _element: HTMLElement) => stop)
  let layout!: (slot: string) => void
  const Stage = () => {
    const [slot, setSlot] = useState('wide')
    layout = setSlot
    return slot ? <TrackVideo key={slot} track={track} /> : null
  }
  const Parent = () => (
    <VideoElements.Provider value={useVideoViews(call, tracks, false, watch)}><Stage /></VideoElements.Provider>
  )
  try {
    await act(async () => root.render(<Parent />))
    const first = container.querySelector('video')
    expect(watch).toHaveBeenCalledWith(call, 'cam', first)
    await act(async () => layout('narrow'))
    expect(container.querySelector('video')).not.toBe(first)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(watch).toHaveBeenLastCalledWith(call, 'cam', container.querySelector('video'))
    expect(view).not.toHaveBeenCalled()
    await act(async () => layout(''))
    expect(stop).toHaveBeenCalledTimes(2)
    expect(view.mock.calls).toEqual([[['cam'], 'hidden']])
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})

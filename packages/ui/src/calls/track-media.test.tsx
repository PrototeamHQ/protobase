// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TrackAudio } from './track-media'
import { useCallDevices } from './use-call-devices'

it('returns the picker and playback to the default output when a speaker refuses the switch', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('MediaStream', class {})
  const container = document.createElement('div')
  const root = createRoot(container)
  const track = { kind: 'audio' } as MediaStreamTrack
  let choices: ReturnType<typeof useCallDevices>
  const Player = () => {
    choices = useCallDevices(undefined, false, async () => {})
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

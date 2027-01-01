// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Call, CallTrackSource, JoinCallOptions } from '@protobase/client/calls'
import { useCallSession } from './use-call-session'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// The calls the session joined, each as the server admits it: with the sources `rights` says then.
const joined: { options: JoinCallOptions; published: CallTrackSource[] }[] = []
const replace = vi.fn(async (_source: CallTrackSource, _track: MediaStreamTrack) => {})
let rights: CallTrackSource[] = []
vi.mock('@protobase/client/calls', () => ({
  PublishRefused: class extends Error {},
  joinCall: async (options: JoinCallOptions) => {
    const published: CallTrackSource[] = []
    joined.push({ options, published })
    const call = {
      member: 'ann',
      get maySend() {
        return rights
      },
      publish: async (tracks: object) => void published.push(...(Object.keys(tracks) as CallTrackSource[])),
      unpublish: async (source: CallTrackSource) => void published.splice(0, published.length, ...published.filter((sent) => sent !== source)),
      replace,
      mute: () => {},
      connections: async () => [],
      leave: () => {},
    }
    options.onState!({ state: 'joined', maySend: rights })
    return call as unknown as Call
  },
}))

// Devices that open when asked, and say whether they run.
const opened: { kind: string; running: boolean }[] = []
const open = (kind: string) => {
  const device = { kind, running: true }
  opened.push(device)
  return { kind, enabled: true, stop: () => void (device.running = false) }
}
const running = () => opened.filter((device) => device.running).map((device) => device.kind)
Object.defineProperty(navigator, 'mediaDevices', {
  value: {
    getUserMedia: async ({ audio, video }: MediaStreamConstraints) => {
      const [sound, picture] = [audio ? [open('audio')] : [], video ? [open('video')] : []]
      return { getTracks: () => [...sound, ...picture], getAudioTracks: () => sound, getVideoTracks: () => picture }
    },
  },
})

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)))

const session = async () => {
  let now: ReturnType<typeof useCallSession>
  const Seen = () => {
    now = useCallSession('/call')
    return null
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<Seen />))
  await settle()
  const run = async (step: () => unknown) => {
    await act(async () => void step())
    await settle()
  }
  return { now: () => now, run, unmount: () => act(() => root.unmount()) }
}

describe('what a call session sends', () => {
  afterEach(() => {
    replace.mockClear()
    joined.length = 0
    opened.length = 0
  })

  it('keeps the previous microphone on failure and retires it only after a successful switch', async () => {
    rights = ['microphone']
    const { now, run, unmount } = await session()
    await run(() => now().join())
    await vi.waitFor(() => expect(running()).toEqual(['audio']))
    const first = opened.find((device) => device.running)!
    replace.mockRejectedValueOnce(new Error('refused'))
    await expect(now().switchInput('microphone', 'second')).rejects.toThrow('refused')
    expect(first.running).toBe(true)
    expect(running()).toEqual(['audio'])
    await act(async () => now().switchInput('microphone', 'third'))
    expect(first.running).toBe(false)
    expect(replace).toHaveBeenCalledTimes(2)
    expect(running()).toEqual(['audio'])
    unmount()
    expect(running()).toEqual([])
  })

  it('keeps both new inputs when the microphone and camera change together', async () => {
    rights = ['microphone', 'camera']
    const { now, run, unmount } = await session()
    await run(() => now().join())
    const before = now().devices!
    await act(async () => {
      await Promise.all([now().switchInput('microphone', 'mic'), now().switchInput('camera', 'cam')])
    })
    expect(now().devices!.microphone).not.toBe(before.microphone)
    expect(now().devices!.camera).not.toBe(before.camera)
    expect(replace.mock.calls).toEqual([['microphone', now().devices!.microphone], ['camera', now().devices!.camera]])
    expect(running()).toEqual(['audio', 'video'])
    await unmount()
    expect(running()).toEqual([])
  })

  it('is what the call allows, and stops the camera it does not', async () => {
    rights = ['microphone']
    const { now, run, unmount } = await session()
    await run(() => now().join())
    await vi.waitFor(() => expect(joined[0]!.published).toEqual(['microphone']))
    await vi.waitFor(() => expect(running()).toEqual(['audio']))
    await vi.waitFor(() => expect(now().self).toBe('ann'))
    await unmount()
  })

  it('follows the rights a reconnect brings: a device no longer allowed stops, and one allowed again waits for its button', async () => {
    rights = ['microphone', 'camera']
    const { now, run, unmount } = await session()
    await run(() => now().join())
    const [{ options, published }] = joined as [(typeof joined)[number]]
    rights = ['microphone']
    await run(() => options.onState!({ state: 'joined', maySend: rights }))
    await vi.waitFor(() => expect([published, running()]).toEqual([['microphone'], ['audio']]))
    rights = ['microphone', 'camera']
    await run(() => options.onState!({ state: 'joined', maySend: rights }))
    await vi.waitFor(() => expect(now().maySend).toEqual(rights))
    await vi.waitFor(() => expect(running()).toEqual(['audio']))
    await run(() => now().toggleCamera())
    await vi.waitFor(() => expect([published, running()]).toEqual([['microphone', 'camera'], ['audio', 'video']]))
    await unmount()
  })

  it('opens the devices of someone who only listened, once they join again and may speak', async () => {
    rights = []
    const { now, run, unmount } = await session()
    await run(() => now().join())
    await vi.waitFor(() => expect(running()).toEqual([]))
    await run(() => joined[0]!.options.onState!({ state: 'left', reason: 'ended' }))
    rights = ['microphone', 'camera']
    await run(() => now().join())
    expect(joined[1]!.published).toEqual([])
    // Both at once: each keeps the other's.
    await run(() => {
      now().toggleMicrophone()
      now().toggleCamera()
    })
    await vi.waitFor(() => expect(joined[1]!.published).toEqual(['microphone', 'camera']))
    await vi.waitFor(() => expect(Object.keys(now().devices!)).toEqual(expect.arrayContaining(['microphone', 'camera'])))
    await unmount()
    await vi.waitFor(() => expect(running()).toEqual([]))
  })
})

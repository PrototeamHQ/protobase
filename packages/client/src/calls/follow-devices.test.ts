import { expect, it, vi } from 'vitest'
import { followDevices } from './follow-devices'

it('reports new devices and ended tracks, dropping out-of-order results and late events', async () => {
  const track = new EventTarget() as MediaStreamTrack
  const replies: ((list: MediaDeviceInfo[]) => void)[] = []
  const media = Object.assign(new EventTarget(), {
    enumerateDevices: () => new Promise<MediaDeviceInfo[]>((resolve) => replies.push(resolve)),
  }) as MediaDevices
  const changed = vi.fn()
  const stop = followDevices([track], changed, media)
  media.dispatchEvent(new Event('devicechange'))
  replies[1]!([{ deviceId: 'new' }, { deviceId: '' }] as MediaDeviceInfo[])
  replies[0]!([{ deviceId: 'old' }] as MediaDeviceInfo[])
  await Promise.resolve()
  expect(changed.mock.calls).toEqual([[[{ deviceId: 'new' }]]])
  track.dispatchEvent(new Event('ended'))
  stop()
  replies[2]!([])
  media.dispatchEvent(new Event('devicechange'))
  track.dispatchEvent(new Event('ended'))
  await Promise.resolve()
  expect(changed).toHaveBeenCalledOnce()
  expect(replies).toHaveLength(3)
})

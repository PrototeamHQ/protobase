import { expect, it } from 'vitest'
import { sendHeight, sendLayers } from './fit-video'

const senderFor = (encodings: RTCRtpEncodingParameters[]) => ({
  track: { getSettings: () => ({ height: 720 }) },
  getParameters: () => ({ encodings }),
  setParameters: async () => {},
}) as unknown as RTCRtpSender

it('pauses and restores requested layers without disabling a single encoding', async () => {
  const encodings = ['q', 'h', 'f'].map((rid) => ({ rid, active: true }))
  const sender = senderFor(encodings)
  await sendLayers(sender, [])
  expect(encodings.map((item) => item.active)).toEqual([false, false, false])
  await sendLayers(sender, ['low', 'high'])
  expect(encodings.map((item) => item.active)).toEqual([true, false, true])
  const single = [{ active: true }]
  await sendLayers(senderFor(single), [])
  expect(single).toEqual([{ active: true }])
})

it('fits each peer independently, pausing hidden video and restoring full resolution', async () => {
  const encodings = [{}]
  const sender = senderFor(encodings)
  await sendHeight(sender, 180)
  expect(encodings).toEqual([{ active: true, scaleResolutionDownBy: 4, maxBitrate: 150000 }])
  await sendHeight(sender, 0)
  expect(encodings).toEqual([{ active: false, scaleResolutionDownBy: 4, maxBitrate: 150000 }])
  await sendHeight(sender, 1080)
  expect(encodings).toEqual([{ active: true, scaleResolutionDownBy: 1 }])
})

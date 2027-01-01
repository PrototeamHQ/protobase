import type { CallVideoLayer } from '@protobase/schema/internal'

const qualityOfRid: Record<string, CallVideoLayer['quality']> = { q: 'low', h: 'medium', f: 'high' }

const change = async (sender: RTCRtpSender, each: (encoding: RTCRtpEncodingParameters) => void) => {
  const parameters = sender.getParameters()
  parameters.encodings.forEach(each)
  // The browser may have renegotiated or removed this sender since it reported its encodings.
  await sender.setParameters(parameters).catch(() => {})
}

/** To a media server: encodes only the sizes of a video that someone watches. One of a single size is left on: paused before its first packet, the server never asks for it again. */
export const sendLayers = (sender: RTCRtpSender, wanted: readonly CallVideoLayer['quality'][]) =>
  change(sender, (encoding) => {
    if (encoding.rid) encoding.active = wanted.includes(qualityOfRid[encoding.rid]!)
  })

/** To one other member: encodes the video no taller than they show it, and not at all while they do not. */
export const sendHeight = (sender: RTCRtpSender, height: number) =>
  change(sender, (encoding) => {
    encoding.active = height > 0
    if (height <= 360) encoding.maxBitrate = height <= 180 ? 150_000 : 500_000
    else delete encoding.maxBitrate
    if (height > 0) encoding.scaleResolutionDownBy = Math.max(1, (sender.track?.getSettings().height ?? height) / height)
  })

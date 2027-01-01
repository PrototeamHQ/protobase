import { expect, it, vi } from 'vitest'
import { audioResends } from './audio-resends'
import { monitorLine, statsOf } from './connection-stats'
import { preferRed } from './prefer-red'
import { resendsNow } from './protect-sound'

it('offers feedback once per Opus section and preserves video and other codecs', () => {
  const section = 'm=audio 9 UDP/TLS/RTP/SAVPF 109\r\na=rtpmap:109 opus/48000/2\r\n'
  const video = 'm=video 9 UDP/TLS/RTP/SAVPF 109\r\na=rtcp-fb:109 nack\r\n'
  const sdp = section + section + video
  const on = audioResends(sdp, true)
  expect(on.match(/a=rtcp-fb:109 nack/g)).toHaveLength(3)
  expect(audioResends(on, true)).toBe(on)
  expect(audioResends(on, false)).toBe(sdp)
})

it('keeps Opus as a fallback when a peer can send redundant sound', () => {
  const opus = { mimeType: 'audio/opus' }
  const red = { mimeType: 'audio/red' }
  const setCodecPreferences = vi.fn()
  vi.stubGlobal('RTCRtpReceiver', { getCapabilities: () => ({ codecs: [opus, red] }) })
  try {
    preferRed({ setCodecPreferences } as unknown as RTCRtpTransceiver)
    expect(setCodecPreferences).toHaveBeenCalledWith([red, opus])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('limits resends by path, preference and recent loss with distinct on and off thresholds', () => {
  expect(resendsNow('lowest-delay', false, 0.2, 20, true)).toBe(false)
  expect(resendsNow('balanced', true, 0.04, 50, false)).toBe(true)
  expect(resendsNow('balanced', true, 0.2, 51, true)).toBe(false)
  expect(resendsNow('balanced', false, 0.2, 150, false)).toBe(true)
  expect(resendsNow('balanced', false, 0.2, 151, true)).toBe(false)
  expect(resendsNow('balanced', false, 0.2, undefined, true)).toBe(false)
  expect(resendsNow('balanced', false, 0.02, 30, true)).toBe(true)
  expect(resendsNow('balanced', false, 0.03, 30, false)).toBe(false)
  expect(resendsNow('balanced', false, 0.01, 30, true)).toBe(false)
})

it('uses only recent loss and ignores RED and video when deciding whether to resend', () => {
  const before = new Map()
  const audio = vi.fn()
  const sample = (packetsReceived: number, packetsLost: number) => statsOf([
    { type: 'codec', id: 'red', mimeType: 'audio/red' },
    { type: 'inbound-rtp', kind: 'audio', id: 'a', packetsReceived, packetsLost },
    { type: 'inbound-rtp', kind: 'video', id: 'v', packetsReceived, packetsLost: 100 },
    { type: 'inbound-rtp', kind: 'audio', codecId: 'red', id: 'b', packetsReceived, packetsLost: 50 },
  ], before, audio)
  sample(10000, 0)
  expect(audio).toHaveBeenLastCalledWith(0)
  expect(sample(10090, 10).lostRatio).toBeCloseTo(10 / 280)
  expect(audio).toHaveBeenLastCalledWith(0.1)
  expect(sample(10190, 10).lostRatio).toBe(0)
})

it('changes buffering and renegotiates only at transitions, even with repeated quality reads', async () => {
  const receiver = { track: { kind: 'audio' }, jitterBufferTarget: 0 }
  let rtt = 0.04
  const offer = vi.fn(async () => {})
  const pc = {
    connectionState: 'connected', signalingState: 'stable', getReceivers: () => [receiver],
    getStats: async () => [
      { type: 'candidate-pair', id: 'p', selected: true, currentRoundTripTime: rtt },
      { type: 'inbound-rtp', kind: 'audio', id: 'a', packetsLost: 10, packetsReceived: 90 },
    ],
  } as unknown as RTCPeerConnection
  vi.useFakeTimers()
  try {
    const line = monitorLine(pc, () => 'balanced', offer, 'peer')
    await line.read()
    await line.read()
    expect(line.asking).toBe(true)
    expect(receiver.jitterBufferTarget).toBe(40)
    expect(offer).toHaveBeenCalledTimes(1)
    rtt = 0.3
    vi.advanceTimersByTime(3000)
    await line.read()
    expect(line.asking).toBe(false)
    expect(receiver.jitterBufferTarget).toBe(0)
    expect(offer).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

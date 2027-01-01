import { describe, expect, it, vi } from 'vitest'
import type { CallClientMessage } from '@protobase/schema/internal'
import { peerLink } from './peer-link'

const description = (type: RTCSdpType, sdp: string) => ({ type, sdp, toJSON: () => ({ type, sdp }) })

// A peer connection that only keeps the signaling state, as the browser would, and rolls back an offer it set when the
// other side's comes.
class FakeConnection {
  signalingState: RTCSignalingState = 'stable'
  localDescription: ReturnType<typeof description> | null = null
  remoteDescription: RTCSessionDescriptionInit | null = null
  currentRemoteDescription: RTCSessionDescriptionInit | null = null
  onnegotiationneeded?: () => Promise<void>
  onicecandidate?: (event: { candidate: { toJSON: () => RTCIceCandidateInit } }) => void
  remoteOffers = 0
  async setLocalDescription() {
    if (this.signalingState === 'have-remote-offer') {
      this.localDescription = description('answer', 'answer')
      this.currentRemoteDescription = this.remoteDescription
      this.signalingState = 'stable'
      return
    }
    this.localDescription = description('offer', 'offer')
    this.signalingState = 'have-local-offer'
  }
  async setRemoteDescription(remote: RTCSessionDescriptionInit) {
    this.remoteDescription = remote
    if (remote.type === 'offer') {
      this.remoteOffers++
      this.signalingState = 'have-remote-offer'
      return
    }
    this.currentRemoteDescription = remote
    this.signalingState = 'stable'
  }
  get pendingLocalDescription() {
    return this.signalingState === 'have-local-offer' ? this.localDescription : null
  }
  replaceTrack = vi.fn(async (_track: MediaStreamTrack) => {})
  setParameters = vi.fn(async (_parameters: RTCRtpSendParameters) => {})
  addTransceiver(track: MediaStreamTrack) {
    const sender = { replaceTrack: async (next: MediaStreamTrack) => {
      await this.replaceTrack(next)
      sender.track = next
    }, track, getParameters: () => ({ encodings: [{}] }), setParameters: this.setParameters }
    return { sender }
  }
  candidates: string[] = []
  async addIceCandidate(candidate: RTCIceCandidateInit) {
    if (!this.remoteDescription) throw new DOMException('No remote description', 'InvalidStateError')
    this.candidates.push(candidate.candidate!)
  }
  getTransceivers() {
    return []
  }
  close() {
    this.signalingState = 'closed'
  }
}

// Ann, whose id sorts first, gives way to Bob when their offers cross.
const annAndBob = async () => {
  const connections: FakeConnection[] = []
  const sent: CallClientMessage[] = []
  const link = peerLink('ann', {
    iceServers: [],
    send: (message) => sent.push(message),
    onTracks: () => {},
    onUnpublished: () => {},
    createPeerConnection: () => {
      connections.push(new FakeConnection())
      return connections.at(-1) as unknown as RTCPeerConnection
    },
  })
  await link.receive({ type: 'peers', members: ['bob'] })
  const offerFromBob = (sdp = 'bob') => link.receive({ type: 'signal', from: 'bob', description: { type: 'offer', sdp } })
  return { link, connections, sent, offerFromBob }
}

const oneWay = async (source: 'microphone' | 'camera' = 'microphone') => {
  const pair = await annAndBob()
  vi.stubGlobal('MediaStream', class { id = 'stream' })
  try {
    const publishing = pair.link.publish({ [source]: { kind: source === 'microphone' ? 'audio' : 'video', getSettings: () => ({ height: 720 }) } as MediaStreamTrack })
    await vi.waitFor(() => expect(pair.sent.at(-1)?.type).toBe('publish'))
    await pair.link.receive({ type: 'published', tracks: [{ cid: 'stream', sid: 'stream' }] })
    await publishing
  } finally {
    vi.unstubAllGlobals()
  }
  await pair.connections[0]!.onnegotiationneeded!()
  await pair.link.receive({ type: 'signal', from: 'bob', description: { type: 'answer', sdp: 'v=0\no=mozilla...' } })
  return pair
}

describe('the peer link', () => {
  it('mutes both inputs and switches a new peer while a sender is still changing devices', async () => {
    const { link, connections } = await oneWay()
    const old = link.sending().get('microphone')!.track
    const next = { kind: 'audio', enabled: true } as MediaStreamTrack
    link.mute('microphone', false)
    let finish!: () => void
    connections[0]!.replaceTrack.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    const switching = link.replace('microphone', next)
    await link.receive({ type: 'peers', members: ['bob', 'cy'] })
    link.mute('microphone', true)
    expect(old.enabled).toBe(false)
    expect(next.enabled).toBe(false)
    finish()
    await switching
    expect(connections[1]!.replaceTrack).toHaveBeenCalledWith(next)
    expect(link.sending().get('microphone')!.track).toBe(next)
  })

  it('skips a departed peer and ignores a closed sender failure during a switch', async () => {
    const { link, connections } = await oneWay()
    await link.receive({ type: 'peers', members: ['bob', 'cy', 'dan'] })
    let fail!: (error: Error) => void
    connections[0]!.replaceTrack.mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject }))
    const next = { kind: 'audio' } as MediaStreamTrack
    const switching = link.replace('microphone', next)
    await link.receive({ type: 'peers', members: ['dan'] })
    fail(new Error('Closed'))
    await switching
    expect(connections[1]!.replaceTrack).not.toHaveBeenCalled()
    expect(connections[2]!.replaceTrack).toHaveBeenCalledWith(next)
    expect(link.sending().get('microphone')!.track).toBe(next)
  })

  it('keeps the requested size on a fresh connection during camera replacement', async () => {
    const { link, connections } = await oneWay('camera')
    await link.receive({ type: 'wanted', by: 'bob', sid: 'stream', height: 180 })
    let fail!: (error: Error) => void
    connections[0]!.replaceTrack.mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject }))
    const next = { kind: 'video', getSettings: () => ({ height: 360 }) } as MediaStreamTrack
    const switching = link.replace('camera', next)
    await link.restartIce()
    fail(new Error('Closed'))
    await switching
    expect(connections[1]!.replaceTrack).toHaveBeenCalledWith(next)
    expect(connections[1]!.setParameters).toHaveBeenCalledTimes(2)
    expect(connections[1]!.setParameters).toHaveBeenLastCalledWith({ encodings: [{ active: true, maxBitrate: 150000, scaleResolutionDownBy: 2 }] })
  })

  it('keeps mute and publication identity on a device switch and rolls back a partial switch', async () => {
    const { link, connections, sent } = await oneWay()
    await link.receive({ type: 'peers', members: ['bob', 'cy'] })
    link.mute('microphone', true)
    const next = { kind: 'audio', enabled: true } as MediaStreamTrack
    await link.replace('microphone', next)
    expect(next.enabled).toBe(false)
    expect(connections.map((pc) => pc.replaceTrack.mock.calls)).toEqual([[[next]], [[next]]])
    expect(link.sending().get('microphone')?.track).toBe(next)
    connections[1]!.replaceTrack.mockRejectedValueOnce(new Error('Device unavailable'))
    const rejected = { kind: 'audio' } as MediaStreamTrack
    await expect(link.replace('microphone', rejected)).rejects.toThrow('Device unavailable')
    expect(connections[0]!.replaceTrack.mock.calls).toEqual([[next], [rejected], [next]])
    expect(link.sending().get('microphone')?.track).toBe(next)
    expect(sent.filter((message) => message.type === 'publish')).toHaveLength(1)
    expect((await link.resumeState('ann'))?.tracks).toEqual([{ cid: 'stream', sid: 'stream', source: 'microphone', kind: 'audio' }])
  })

  it('ignores candidates from the replaced connection until the fresh answer arrives', async () => {
    const { link, connections, sent } = await oneWay()
    await link.resumed(true)
    const fresh = connections[1]!
    await fresh.onnegotiationneeded!()
    expect(sent.at(-1)).toEqual({ type: 'signal', to: 'bob', description: { type: 'offer', sdp: 'offer', fresh: true } })
    const candidate = (value: string) => link.receive({ type: 'signal', from: 'bob', candidate: { candidate: value } })
    await candidate('old')
    await link.receive({ type: 'signal', from: 'bob', description: { type: 'answer', sdp: 'answer' } })
    await candidate('new')
    expect(fresh.candidates).toEqual(['new'])
  })

  it('waits for the local offer before replacing the connection on a manual restart', async () => {
    const { link, connections } = await oneWay()
    const old = connections[0]!
    const offer = old.onnegotiationneeded!()
    const restart = link.restartIce()
    expect(old.signalingState).toBe('have-local-offer')
    await Promise.all([offer, restart])
    expect(connections.map((pc) => pc.signalingState)).toEqual(['closed', 'stable'])
  })

  it('does not send an offer rolled back while the other side was offering', async () => {
    const { connections, sent } = await annAndBob()
    const pc = connections[0]!
    const offer = pc.onnegotiationneeded!()
    await pc.setRemoteDescription({ type: 'offer', sdp: 'crossing' })
    await offer
    await pc.onnegotiationneeded!()
    expect(pc.signalingState).toBe('have-remote-offer')
    expect(sent).toEqual([])
  })

  it('answers a crossing offer on a new connection when the one it gave way on was never negotiated', async () => {
    const { connections, sent, offerFromBob } = await annAndBob()
    void connections[0]!.onnegotiationneeded!()
    await offerFromBob()
    expect(connections.map((connection) => connection.signalingState)).toEqual(['closed', 'stable'])
    expect(connections[1]!.remoteOffers).toBe(1)
    expect(sent.at(-1)).toEqual({ type: 'signal', to: 'bob', description: { type: 'answer', sdp: 'answer' } })
    // A candidate the closed connection still gathers is never sent.
    const before = sent.length
    connections[0]!.onicecandidate!({ candidate: { toJSON: () => ({ candidate: 'old' }) } })
    expect(sent).toHaveLength(before)
  })

  it('rolls back on the same connection once it was negotiated', async () => {
    const { connections, offerFromBob } = await annAndBob()
    await offerFromBob()
    await connections[0]!.onnegotiationneeded!()
    await offerFromBob()
    expect(connections).toHaveLength(1)
    expect(connections[0]!.remoteOffers).toBe(2)
  })

  it("keeps its own offer when Firefox's crosses it, since Firefox gives way to Chromium", async () => {
    const { connections, offerFromBob } = await annAndBob()
    await connections[0]!.onnegotiationneeded!()
    await offerFromBob('v=0\no=mozilla...THIS_IS_SDPARTA 0 0 IN IP4 0.0.0.0')
    expect(connections).toHaveLength(1)
    expect(connections[0]!.signalingState).toBe('have-local-offer')
    expect(connections[0]!.remoteOffers).toBe(0)
  })
})

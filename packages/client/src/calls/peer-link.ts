import { muteInput, replaceInput, type InputTrack } from './replace-input'
import { preferRed } from './prefer-red'
import { sendHeight } from './fit-video'
import { withKeptRole } from './keep-role'
import { PublishRefused } from './publish-refused'
import type { CallCandidate, CallDescription, CallRemoteTrack, CallServerMessage, CallTrackSource } from '@protobase/schema/internal'
import { createPeerConnection as newPeerConnection, type MediaLink, type MediaLinkInput } from './media-link'
import { audioResends } from './audio-resends'
import { monitorLine } from './connection-stats'
import { midsByStreamId } from './msid-tracks'

// `makingOffer` is the local offer being set, while it is.
type Peer = { heights: Map<CallTrackSource, number>; pc: RTCPeerConnection; line: ReturnType<typeof monitorLine>; polite: boolean; needsFreshReceiver?: boolean; makingOffer?: Promise<void>; ignoreOffer: boolean; senders: Map<CallTrackSource, RTCRtpSender> }
// Each sent track on a stream of its own, whose id names it: the receiving browser reads it in the description's msid.
type LocalTrack = InputTrack & { sid: string; stream: MediaStream }

// Whether a description was made by Firefox, whose session lines name it, and whether this browser is Firefox.
const firefoxMade = (sdp: string) => /^o=mozilla/m.test(sdp)
const inFirefox = typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent)

/**
 * Who gives way when this side's offer crosses the other's: Firefox, when only one of the two is, since an offer
 * Chromium rolls back for Firefox's leaves their header extension ids clashing and Chromium's next offer fails;
 * otherwise the member whose id sorts first.
 */
const politeTo = (peer: { polite: boolean }, offer: string) => (inFirefox === firefoxMade(offer) ? peer.polite : inFirefox)

/**
 * The media link without a media server: one `RTCPeerConnection` to each other member, whose browser answers, so either
 * side may offer. Protobase passes the descriptions and candidates between the two ("perfect negotiation": the member
 * whose id sorts first gives way when both offer at once, or Firefox to Chromium) and says who is in the call and which tracks each member
 * hears. A track goes by the id of the stream the sending browser sends it on, which the receiving browser sees too.
 */
export const peerLink = (self: string, { iceServers, sound = () => 'balanced', send, onTracks, onPathLost, createPeerConnection = newPeerConnection }: MediaLinkInput): MediaLink => {
  const peers = new Map<string, Peer>()
  const local = new Map<CallTrackSource, LocalTrack>()
  let remote: CallRemoteTrack[] = []
  let publishing: { resolve: () => void; reject: (error: Error) => void } | undefined
  let publishes: Promise<unknown> = Promise.resolve()

  // Each sent track on a transceiver of its own: one the other side's offer made would keep that offer's msid, and the
  // other browser could not tell which track it carries.
  const sendOn = (pc: RTCPeerConnection, { track, stream }: LocalTrack) => {
    const transceiver = pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] })
    if (track.kind === 'audio') preferRed(transceiver)
    return transceiver.sender
  }

  const receivedTrack = ({ member, sid }: CallRemoteTrack) => {
    const pc = peers.get(member)?.pc
    const mid = pc?.remoteDescription && midsByStreamId(pc.remoteDescription.sdp).get(sid)
    return mid === undefined ? undefined : pc!.getTransceivers().find((transceiver) => transceiver.mid === mid)?.receiver.track
  }
  const emitTracks = () => onTracks(remote.map((track) => ({ ...track, ...(receivedTrack(track) && { track: receivedTrack(track) }) })))

  const closePeer = (peer: Peer) => {
    for (const [source, sender] of peer.senders) local.get(source)?.switching?.senders.delete(sender)
    peer.pc.close()
  }
  const fit = (peer: Peer, source: CallTrackSource) => {
    const height = peer.heights.get(source)
    const sender = peer.senders.get(source)
    if (sender && height !== undefined) return sendHeight(sender, height)
  }

  // The peer's connection, new, sending this member's tracks; the one before it, if any, is closed by the caller.
  const open = (member: string, peer: Peer, fresh = false) => {
    const pc = createPeerConnection({ iceServers })
    peer.pc = pc
    peer.senders = new Map()
    const offer = async () => {
      if (pc.signalingState !== 'stable') return
      const making = pc.setLocalDescription()
      peer.makingOffer = making
      try {
        await making
        if (peer.pc === pc && pc.pendingLocalDescription?.type === 'offer') {
          send({ type: 'signal', to: member, description: { ...withKeptRole(pc), ...(fresh && { fresh }) } })
          fresh = false
        }
      } finally {
        if (peer.makingOffer === making) peer.makingOffer = undefined
      }
    }
    pc.onnegotiationneeded = offer
    peer.line = monitorLine(pc, sound, offer, member)
    pc.onicecandidate = (event) => {
      if (event.candidate && peer.pc === pc) send({ type: 'signal', to: member, candidate: event.candidate.toJSON() as CallCandidate })
    }
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') onPathLost?.()
    }
    pc.ontrack = () => emitTracks()
    for (const [source, sending] of local) {
      const sender = sendOn(pc, sending)
      peer.senders.set(source, sender)
      sending.switching?.senders.add(sender)
      void fit(peer, source)
    }
  }
  const connect = (member: string) => {
    const peer = { heights: new Map(), polite: self < member, ignoreOffer: false } as Peer
    peers.set(member, peer)
    open(member, peer)
    return peer
  }
  /**
   * Chromium sometimes gathers no candidates on a connection whose first offer it rolled back, so neither side ever
   * checks: the side that gives way on a connection never negotiated starts on a new one instead, once its offer is set.
   */
  const renew = async (member: string, peer: Peer) => {
    await peer.makingOffer
    closePeer(peer)
    open(member, peer)
  }
  // Some receivers stop decoding on a restarted one-way connection. When we can make a new
  // offer with the same streams, replace both ends together so the receiver gets fresh tracks.
  const restartPath = (member: string, peer: Peer) => {
    const { pc } = peer
    if (!inFirefox && peer.needsFreshReceiver && local.size && !remote.some((track) => track.member === member)) {
      closePeer(peer)
      open(member, peer, true)
    } else pc.restartIce()
  }
  const restartPaths = async (restart: boolean, resuming: boolean) => {
    for (const [member, peer] of peers) {
      const { pc } = peer
      await peer.makingOffer
      if (peers.get(member) !== peer || peer.pc !== pc) continue
      // Only a lost socket strands an offer. On a manual restart its answer can still arrive.
      const lostOffer = resuming && pc.signalingState === 'have-local-offer'
      if (lostOffer) {
        await pc.setLocalDescription({ type: 'rollback' })
        if (peers.get(member) !== peer || peer.pc !== pc) continue
      }
      if (restart || lostOffer) restartPath(member, peer)
    }
  }
  const disconnect = (member: string) => {
    const peer = peers.get(member)
    if (peer) closePeer(peer)
    peers.delete(member)
  }

  const signal = async (from: string, description?: CallDescription, candidate?: CallCandidate) => {
    // The other member may reach this browser before the list that names them does.
    const peer = peers.get(from) ?? connect(from)
    if (description) {
      const collision = description.type === 'offer' && (peer.makingOffer !== undefined || peer.pc.signalingState !== 'stable')
      peer.ignoreOffer = !politeTo(peer, description.sdp) && collision
      if (peer.ignoreOffer) return
      if ((collision && !peer.pc.currentRemoteDescription) || (description.type === 'offer' && description.fresh)) await renew(from, peer)
    }
    const { pc } = peer
    if (description) {
      // The browser can rewrite the origin line when it stores the description.
      peer.needsFreshReceiver = firefoxMade(description.sdp)
      await pc.setRemoteDescription({ type: description.type, sdp: audioResends(description.sdp, peer.line.asking) })
      if (description.type === 'offer') {
        await pc.setLocalDescription()
        send({ type: 'signal', to: from, description: pc.localDescription!.toJSON() as CallDescription })
      }
      emitTracks()
    }
    // Peer descriptions precede their candidates on the socket. Until the fresh answer,
    // a candidate still in transit belongs to the connection we replaced.
    if (candidate && pc.remoteDescription) {
      await pc.addIceCandidate(candidate).catch((error: unknown) => {
        if (!peer.ignoreOffer) throw error
      })
    }
  }

  const receive = async (message: CallServerMessage) => {
    switch (message.type) {
      case 'peers': {
        const present = new Set(message.members)
        for (const member of peers.keys()) if (!present.has(member)) disconnect(member)
        for (const member of present) if (!peers.has(member)) connect(member)
        return
      }
      case 'signal':
        return signal(message.from, message.description, message.candidate)
      case 'tracks':
        remote = message.tracks
        emitTracks()
        return
      case 'wanted': {
        if (!('by' in message)) return
        const video = [...local].find(([, track]) => track.sid === message.sid && track.track.kind === 'video')
        const peer = peers.get(message.by)
        if (peer && video) {
          peer.heights.set(video[0], message.height)
          await fit(peer, video[0])
        }
        return
      }
      case 'published':
        publishing?.resolve()
        return
      case 'publish-refused':
        publishing?.reject(new PublishRefused(message.reason))
        return
    }
  }

  const publishNow = async (tracks: Partial<Record<CallTrackSource, MediaStreamTrack>>) => {
    const added = Object.entries(tracks) as [CallTrackSource, MediaStreamTrack][]
    for (const [source] of added) if (local.has(source)) throw new Error(`The call already sends a ${source} track: unpublish it first`)
    if (added.length === 0) return
    const sending = added.map(([source, track]): [CallTrackSource, LocalTrack] => {
      const stream = new MediaStream([track])
      return [source, { track, sid: stream.id, stream }]
    })
    const answered = new Promise<void>((resolve, reject) => (publishing = { resolve, reject }))
    send({ type: 'publish', tracks: sending.map(([source, { track, sid }]) => ({ cid: sid, kind: track.kind as 'audio' | 'video', source })) })
    try {
      await answered
    } finally {
      publishing = undefined
    }
    for (const [source, track] of sending) {
      local.set(source, track)
      for (const peer of peers.values()) peer.senders.set(source, sendOn(peer.pc, track))
    }
  }

  return {
    receive,
    publish: (tracks) => {
      const next = publishes.then(() => publishNow(tracks))
      publishes = next.catch(() => {})
      return next
    },
    replace: async (source, track) => {
      await replaceInput(local.get(source), track, [...peers.values()].flatMap((peer) => peer.senders.get(source) ?? []))
      if (track.kind === 'video') await Promise.all([...peers.values()].map((peer) => fit(peer, source)))
    },
    unpublish: async (source) => {
      const sending = local.get(source)
      if (!sending) return
      local.delete(source)
      for (const peer of peers.values()) {
        const sender = peer.senders.get(source)
        if (sender && peer.pc.signalingState !== 'closed') peer.pc.removeTrack(sender)
        peer.heights.delete(source)
        peer.senders.delete(source)
      }
      send({ type: 'unpublish', sid: sending.sid })
    },
    mute: (source, muted) => {
      const sending = local.get(source)
      if (!sending) return
      muteInput(sending, muted)
      send({ type: 'mute', sid: sending.sid, muted })
    },
    restartIce: () => restartPaths(true, false),
    // The browsers' connections outlast the server's session: a new one only needs the member's tracks.
    resumeState: async (participant) => ({
      participant,
      tracks: [...local].map(([source, { track, sid }]) => ({ cid: sid, sid, kind: track.kind as 'audio' | 'video', source })),
    }),
    resumed: (restart) => restartPaths(restart, true),
    sending: () => new Map([...local].map(([source, { track }]) => [source, { track, simulcast: false }])),
    connections: () => Promise.all([...peers.values()].map((peer) => peer.line.read())),
    close: () => {
      publishing?.reject(new Error('The call ended'))
      for (const member of [...peers.keys()]) disconnect(member)
    },
  }
}

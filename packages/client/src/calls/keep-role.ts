const roleIn = (sdp: string | undefined) => /^a=setup:(\w+)/m.exec(sdp ?? '')?.[1]

/** Our offer, naming the encryption role this side already has: left open, Firefox may pick the other one on new network paths, which Chrome refuses. */
export const withKeptRole = (pc: RTCPeerConnection): { type: 'offer'; sdp: string } => {
  const offer = pc.localDescription!
  if (offer.type !== 'offer') throw new Error('Expected a local offer')
  if (!pc.currentRemoteDescription) return { type: offer.type, sdp: offer.sdp }
  const own = roleIn(pc.currentLocalDescription?.sdp)
  const role = own === 'actpass' ? (roleIn(pc.currentRemoteDescription.sdp) === 'active' ? 'passive' : 'active') : own
  if (role !== 'active' && role !== 'passive') return { type: offer.type, sdp: offer.sdp }
  return { type: offer.type, sdp: offer.sdp.replaceAll('a=setup:actpass', `a=setup:${role}`) }
}

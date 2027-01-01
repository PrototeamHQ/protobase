import { expect, it } from 'vitest'
import { withKeptRole } from './keep-role'

it.each([
  ['actpass', 'active', 'passive'],
  ['actpass', 'passive', 'active'],
  ['active', 'actpass', 'active'],
  ['passive', 'actpass', 'passive'],
])('retains the negotiated role for %s against %s on every media section', (own, remote, expected) => {
  const offer = { type: 'offer', sdp: 'a=setup:actpass\r\nm=audio\r\na=setup:actpass\r\n' }
  const pc = {
    localDescription: offer,
    currentLocalDescription: { sdp: `a=setup:${own}` },
    currentRemoteDescription: { sdp: `a=setup:${remote}` },
  } as RTCPeerConnection
  expect(withKeptRole(pc)).toEqual({ type: 'offer', sdp: `a=setup:${expected}\r\nm=audio\r\na=setup:${expected}\r\n` })
  expect(offer.sdp).toContain('a=setup:actpass')
})

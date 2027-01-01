import type { CallSound } from '@protobase/schema/internal'

/** Resends need a short path. A relay can answer from its own packet cache. */
export const resendsNow = (sound: CallSound, peer: boolean, loss: number, roundTripMs: number | undefined, asking: boolean) =>
  sound === 'balanced' && roundTripMs !== undefined && roundTripMs <= (peer ? 50 : 150) && loss > (asking ? 0.01 : 0.03)

/** Give a resend one round trip to arrive. Otherwise let the browser choose its minimum. */
export const bufferSound = (pc: RTCPeerConnection, target: number, accepted?: Set<string>) => {
  for (const { receiver, mid } of pc.getTransceivers()) {
    if (receiver.track.kind === 'audio' && 'jitterBufferTarget' in receiver) receiver.jitterBufferTarget = accepted && (!mid || !accepted.has(mid)) ? 0 : target
  }
}

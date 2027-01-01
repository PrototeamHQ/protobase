import type { CallSound } from '@protobase/schema/internal'
import { bufferSound, resendsNow } from './protect-sound'

/**
 * How one of the member's connections fares: to another member (`member`), or to the media server (no `member`). Its
 * state, and once connected, the round trip of its network path and the share of recent packets lost.
 */
export type CallConnection = { member?: string; state: RTCPeerConnectionState; roundTripMs?: number; lostRatio?: number }

type Stat = { type: string; id: string; [field: string]: unknown }

/** What `connectionOf` reads of a connection's stats: the selected candidate pair's round trip, and the received media's losses. */
type Counts = { lost: number; received: number }

export const statsOf = (report: Iterable<Stat>, before = new Map<string, Counts>(), audio?: (loss: number) => void, accepted?: Set<string>): Pick<CallConnection, 'roundTripMs' | 'lostRatio'> => {
  const stats = [...report]
  const transport = stats.find((stat) => stat.type === 'transport' && typeof stat.selectedCandidatePairId === 'string')
  // During a restart an old path can still be nominated. Prefer the selected pair,
  // and only infer it from nomination when there is just one possible path.
  const pairs = stats.filter((stat) => stat.type === 'candidate-pair')
  const nominated = pairs.filter((pair) => pair.nominated && pair.state === 'succeeded')
  const pair = transport
    ? pairs.find((pair) => pair.id === transport.selectedCandidatePairId)
    : pairs.find((pair) => pair.selected) ?? (nominated.length === 1 ? nominated[0] : undefined)
  let lost = 0
  let received = 0
  let plainLoss = 0
  const previous = new Map(before)
  before.clear()
  for (const stat of stats) {
    if (stat.type !== 'inbound-rtp') continue
    const now = { lost: Number(stat.packetsLost ?? 0), received: Number(stat.packetsReceived ?? 0) }
    const last = previous.get(stat.id)
    before.set(stat.id, now)
    const missing = Math.max(0, now.lost - (last?.lost ?? 0))
    const got = Math.max(0, now.received - (last?.received ?? 0))
    lost += missing
    received += got
    if (stat.kind !== 'audio' || !missing || (accepted && !accepted.has(String(stat.mid)))) continue
    const codec = stats.find((entry) => entry.id === stat.codecId)
    if (String(codec?.mimeType).toLowerCase() !== 'audio/red') plainLoss = Math.max(plainLoss, missing / (missing + got))
  }
  audio?.(plainLoss)
  const roundTrip = typeof pair?.currentRoundTripTime === 'number' ? pair.currentRoundTripTime * 1000 : undefined
  return { ...(roundTrip !== undefined && { roundTripMs: roundTrip }), ...(lost + received > 0 && { lostRatio: lost / (lost + received) }) }
}

// The call view and the sound controller share one sample per interval, so reading quality
// more often cannot shorten the loss window to just a handful of packets.
export const monitorLine = (pc: RTCPeerConnection, sound: () => CallSound, offer: () => Promise<void>, member?: string, accepted?: Set<string>) => {
  const counts = new Map<string, Counts>()
  let last = -Infinity
  let asking = false
  let report: ReturnType<typeof statsOf> = {}
  return {
    get asking() { return asking },
    read: async (): Promise<CallConnection> => {
      const state = pc.connectionState
      if (state === 'connected' && performance.now() - last >= 2000) {
        last = performance.now()
        let loss = 0
        report = statsOf((await pc.getStats()).values(), counts, (value) => { loss = value }, accepted)
        if (pc.signalingState === 'stable') {
          // Some browsers report the inner Opus codec even when the peer sends RED.
          const peer = member !== undefined
          const red = peer && /^m=audio \S+ \S+ (\d+)\b[^]*?^a=rtpmap:\1 red\//im.test(pc.remoteDescription?.sdp ?? '') && / red\//i.test(pc.localDescription?.sdp ?? '')
          const next = !red && resendsNow(sound(), peer, loss, report.roundTripMs, asking)
          bufferSound(pc, next ? Math.ceil(report.roundTripMs!) : 0, accepted)
          if (asking !== next) {
            asking = next
            try {
              await offer()
            } catch (error) {
              // The old feedback agreement still applies if we could not make the offer.
              asking = !next
              throw error
            }
          }
        }
      }
      return { ...(member !== undefined && { member }), state, ...(state === 'connected' && report) }
    },
  }
}

import type { CallRing, RingsClient } from '@protobase/client'
import { ringNotice } from '@protobase/schema/internal'
import { fakeRelay } from './fake-relay'

/**
 * The calls ringing the signed-in user, for stories: `declined` the calls declined on this page, and `elsewhere` ends
 * the rings as an answer on another device does, telling the page over its relay.
 */
export const fakeRings = (initial: CallRing[]) => {
  let rings = [...initial]
  const declined: string[] = []
  const relay = fakeRelay()
  const client: RingsClient = {
    list: async () => rings,
    decline: async (call) => {
      declined.push(call)
      rings = rings.filter((ring) => ring.call !== call)
    },
  }
  return {
    client,
    declined,
    relay,
    elsewhere: () => {
      rings = []
      relay.push([{ resource: ringNotice, key: 'story', operation: 'update' }])
    },
  }
}

export type FakeRings = ReturnType<typeof fakeRings>

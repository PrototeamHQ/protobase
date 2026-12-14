import { randomUUID } from 'node:crypto'
import type { Publication } from '../realtime/broadcast-hub'
import { RelayRefusal, type RelayClient } from './relay-commands'
import { supabaseChannel } from './supabase-channels'

// A JSON object, which the relay carries; not an array, nor binary bytes, which the broadcast API also takes.
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value)

/**
 * Sends broadcasts to the relay channels of their supabase-js topics, `sb:<topic>` or `sb-private:<topic>`, each as an
 * event of its own name with its payload, to every socket the app joined to the channel, and gives those the relay
 * refused, such as an event of a name it keeps for itself, after sending the others. A binary payload stays off the
 * relay, which carries JSON objects only.
 */
export const relayBroadcasts = (send: RelayClient['send']) => async (publications: readonly Publication[]) => {
  const refused: Publication[] = []
  for (const publication of publications) {
    const { topic, event, payload, private: isPrivate } = publication
    if (!isRecord(payload)) continue
    const channel = supabaseChannel(topic.replace(/^realtime:/, ''), isPrivate)
    await send({ kind: 'publish', id: randomUUID(), channel, event, payload }).catch((error: unknown) => {
      if (!(error instanceof RelayRefusal)) throw error
      refused.push(publication)
    })
  }
  return refused
}

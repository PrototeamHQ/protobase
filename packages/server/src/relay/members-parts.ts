import type { MembersCommand } from './relay-commands'

const encoder = new TextEncoder()
const bytesOf = (value: unknown) => encoder.encode(JSON.stringify(value)).length

/**
 * A join or leave as the commands that carry its people in order, each one's request body, `{ channel, users }` as
 * JSON, at most `requestBytes`. `undefined` when one person's body alone is over it, which the relay refuses on every try.
 */
export const membersParts = (command: MembersCommand, requestBytes: number): MembersCommand[] | undefined => {
  const envelope = bytesOf({ channel: command.channel, users: [] })
  const parts: MembersCommand[] = []
  let users: string[] = []
  let bytes = envelope
  for (const user of command.users) {
    const size = bytesOf(user)
    if (envelope + size > requestBytes) return
    if (users.length > 0 && bytes + 1 + size > requestBytes) {
      parts.push({ ...command, users })
      users = []
      bytes = envelope
    }
    bytes += (users.length > 0 ? 1 : 0) + size
    users.push(user)
  }
  return users.length > 0 || parts.length === 0 ? [...parts, { ...command, users }] : parts
}

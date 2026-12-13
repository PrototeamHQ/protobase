import { membersParts } from './members-parts'
import { commandRequest, type RelayCommand } from './relay-commands'
import { maxRequestBytes } from './relay-options'

/**
 * The most the commands of one `relay.send` job take as JSON, so a job's row stays small to write. A command alone may
 * go a few bytes over, as its request may be up to `maxRequestBytes`.
 */
export const sendJobBytes = maxRequestBytes

/** A command over the relay's request limit, dropped where it was queued. */
export type DroppedCommand = { command: RelayCommand; bytes: number }

const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value))

// A command as those whose request bodies are each within `requestBytes`: a join or leave in parts of its people, in
// order; none for one the relay would refuse whatever its tries, a notice over it or a person whose body alone is.
const withinRequest = (command: RelayCommand, requestBytes: number): RelayCommand[] | undefined => {
  if (command.kind !== 'publish') return membersParts(command, requestBytes)
  return bytesOf(commandRequest(command).body) > requestBytes ? undefined : [command]
}

/**
 * Commands as the jobs of `relay.send` that carry them, in order, each job's at most `sendJobBytes` as JSON. A join or
 * leave goes as several, each request body within `requestBytes`, in its place. A command the relay would refuse
 * whatever its tries, a notice whose request body is over `requestBytes` or a join or leave of someone whose body alone
 * is, is left out, in `dropped`.
 */
export const commandBatches = (commands: readonly RelayCommand[], requestBytes: number) => {
  const batches: RelayCommand[][] = []
  const dropped: DroppedCommand[] = []
  let batch: RelayCommand[] = []
  let batchBytes = 0
  const parts = commands.flatMap((command) => {
    const within = withinRequest(command, requestBytes)
    if (!within) dropped.push({ command, bytes: bytesOf(commandRequest(command).body) })
    return within ?? []
  })
  for (const command of parts) {
    const bytes = bytesOf(command)
    if (batch.length > 0 && batchBytes + bytes > sendJobBytes) {
      batches.push(batch)
      batch = []
      batchBytes = 0
    }
    batch.push(command)
    batchBytes += bytes
  }
  if (batch.length > 0) batches.push(batch)
  return { batches, dropped }
}

/** The error a queue's dropped commands are reported as: how many, and the first one's kind, channel and size. */
export const droppedError = (dropped: readonly DroppedCommand[], requestBytes: number) => {
  const [{ command, bytes }] = dropped as [DroppedCommand]
  return new Error(
    `Dropped ${dropped.length} relay command${dropped.length === 1 ? '' : 's'} over the relay's request limit of ${requestBytes} bytes, which it refuses; the first: ${command.kind} to ${command.channel}, ${bytes} bytes`,
  )
}

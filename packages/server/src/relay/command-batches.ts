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

/**
 * Commands as the jobs of `relay.send` that carry them, in order, each job's at most `sendJobBytes` as JSON. A notice
 * whose request body is over `requestBytes` is left out, in `dropped`: the relay refuses it whatever its tries. A
 * members command never is, as the client sends its people in requests of `membersBytes`.
 */
export const commandBatches = (commands: readonly RelayCommand[], requestBytes: number) => {
  const batches: RelayCommand[][] = []
  const dropped: DroppedCommand[] = []
  let batch: RelayCommand[] = []
  let batchBytes = 0
  for (const command of commands) {
    const request = command.kind === 'publish' ? bytesOf(commandRequest(command).body) : 0
    if (request > requestBytes) {
      dropped.push({ command, bytes: request })
      continue
    }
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

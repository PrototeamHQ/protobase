/**
 * The most a job's stored data may take as JSON. A job's row is written, logged and read whole: a large one holds the
 * database's write-ahead log for every other write while it goes to disk, on a shared database every app's.
 */
export const maxPayloadBytes = 1024 * 1024

/** A job refused when it was queued, as its payload is over `maxPayloadBytes`: queuing it again changes nothing. */
export class PayloadTooLarge extends Error {
  override name = 'PayloadTooLarge'
}

/** The size of `data`, what a job stores, as JSON. */
export const payloadBytes = (data: unknown) => Buffer.byteLength(JSON.stringify(data) ?? 'null')

/** Throws a `PayloadTooLarge` naming the job when `data`, what it stores, is over `maxPayloadBytes` as JSON. */
export const checkPayloadSize = (name: string, data: unknown) => {
  const bytes = payloadBytes(data)
  if (bytes <= maxPayloadBytes) return
  throw new PayloadTooLarge(`Job "${name}" has a payload of ${bytes} bytes as JSON, over the ${maxPayloadBytes} a job may carry: store the data in object storage, such as the app's file storage with storeFile from @protobase/server when it configures files, and pass its key in the payload`)
}

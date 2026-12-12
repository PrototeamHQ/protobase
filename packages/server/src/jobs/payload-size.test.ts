import { describe, expect, it } from 'vitest'
import { checkPayloadSize, maxPayloadBytes, PayloadTooLarge } from './payload-size'

// A JSON string of `bytes` bytes: the text and its two quotes.
const ofBytes = (bytes: number) => 'x'.repeat(bytes - 2)

describe('checkPayloadSize', () => {
  it('takes a payload up to the limit as JSON, and none at all', () => {
    expect(() => checkPayloadSize('reports.build', ofBytes(maxPayloadBytes))).not.toThrow()
    expect(() => checkPayloadSize('reports.build', undefined)).not.toThrow()
  })

  it('refuses one byte more, naming the job and the way out', () => {
    expect(() => checkPayloadSize('reports.build', ofBytes(maxPayloadBytes + 1))).toThrow(PayloadTooLarge)
    expect(() => checkPayloadSize('reports.build', ofBytes(maxPayloadBytes + 1))).toThrow(
      `Job "reports.build" has a payload of ${maxPayloadBytes + 1} bytes as JSON, over the ${maxPayloadBytes} a job may carry: store the data in object storage, such as the app's file storage with storeFile from @protobase/server when it configures files, and pass its key in the payload`,
    )
  })

  it('counts bytes, not characters', () => {
    expect(() => checkPayloadSize('reports.build', 'é'.repeat(maxPayloadBytes / 2))).toThrow(PayloadTooLarge)
  })
})

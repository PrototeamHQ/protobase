import { describe, expect, it } from 'vitest'
import { maxPayloadBytes, PayloadTooLarge, payloadBytes } from '../jobs/payload-size'
import { firstTry, nextTry, type DeliveryPayload } from './delivery-tries'
import { maxTries } from './retry-schedule'

const event = (body: string) => ({ id: 'e1', type: 'items.updated', data: { body } }) as never
// The body that makes a delivery's last try exactly as large as a job may carry.
const fullBody = 'x'.repeat(maxPayloadBytes - payloadBytes({ subscription: 's', event: event(''), attempt: maxTries }))

describe('delivery tries', () => {
  it('refuses a delivery whose last try would be over the payload limit, and takes one whose last try fits', () => {
    expect(() => firstTry('webhooks.deliver', 's', event(`${fullBody}x`))).toThrow(PayloadTooLarge)
    expect(firstTry('webhooks.deliver', 's', event(fullBody))).toEqual({ subscription: 's', event: event(fullBody), attempt: 1 })
  })

  it('queues every retry of a delivery that fit, leaving out the error that would put one over the limit', () => {
    let payload: DeliveryPayload = firstTry('webhooks.deliver', 's', event(fullBody))
    while (payload.attempt < maxTries) {
      payload = nextTry(payload, payload.event, 'connection refused')
      expect(payloadBytes(payload)).toBeLessThanOrEqual(maxPayloadBytes)
    }
    expect(payload).toEqual({ subscription: 's', event: event(fullBody), attempt: maxTries })
    expect(nextTry(firstTry('webhooks.deliver', 's', event('small')), event('small'), 'connection refused')).toEqual({ subscription: 's', event: event('small'), attempt: 2, lastError: 'connection refused' })
  })

  it('sends the event as stored when it shaped now would put the retry over the limit', () => {
    const payload = firstTry('webhooks.deliver', 's', event(fullBody))
    expect(nextTry(payload, event(`${fullBody}more`), 'connection refused')).toEqual({ subscription: 's', event: event(fullBody), attempt: 2 })
  })
})

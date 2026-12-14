import { checkPayloadSize, maxPayloadBytes, payloadBytes } from '../jobs/payload-size'
import { maxTries } from './retry-schedule'
import type { SubscriptionEvent } from './subscription'

/** A delivery waiting in the job queue: the event as its subscriber sees it, never a sensitive value. */
export type DeliveryPayload = { subscription: string; event: SubscriptionEvent; attempt: number; lastError?: string }

/** A delivery's first try, refused as `job` would refuse its last, whose counter takes more digits. */
export const firstTry = (job: string, subscription: string, event: SubscriptionEvent): DeliveryPayload => {
  checkPayloadSize(job, { subscription, event, attempt: maxTries })
  return { subscription, event, attempt: 1 }
}

/**
 * The try after `payload`'s failed with `error`, of the event as shaped now. It leaves out the error, then takes the
 * event as stored, when that would put it over the payload limit, which the stored event fits within on every try.
 */
export const nextTry = (payload: DeliveryPayload, event: SubscriptionEvent, error: string): DeliveryPayload => {
  const next = { subscription: payload.subscription, event, attempt: payload.attempt + 1 }
  return [{ ...next, lastError: error }, next].find((data) => payloadBytes(data) <= maxPayloadBytes) ?? { ...next, event: payload.event }
}

import { sign, type KeyObject } from 'node:crypto'
import { releaseStatementContext, type ReleaseBinding } from '@protobase/schema/internal'

/**
 * The statement of a release bound to `binding` (see `releaseStatementFile`): its payload names `appId` only when the
 * binding does, and it is signed with `signingKey` when there is one. The device verifies the signature over the
 * payload's decoded bytes as they are, then parses those same bytes; an app without a key of its own takes it
 * unsigned.
 */
export const releaseStatement = ({ manifest, order, appId }: ReleaseBinding, signingKey?: KeyObject) => {
  const payload = Buffer.from(JSON.stringify(appId === undefined ? { manifest, order } : { manifest, order, appId }))
  if (!signingKey) return new TextEncoder().encode(JSON.stringify({ payload: payload.toString('hex') }))
  const signature = sign('sha256', Buffer.concat([Buffer.from(releaseStatementContext), payload]), signingKey)
  return new TextEncoder().encode(JSON.stringify({ payload: payload.toString('hex'), signature: signature.toString('hex') }))
}

import { sign, type KeyObject } from 'node:crypto'
import { releaseStatementContext, type ReleaseBinding } from '@protobase/schema/internal'

/**
 * The statement of a release bound to `binding` (see `releaseStatementFile`), signed with `signingKey`. The device
 * verifies the signature over the payload's decoded bytes as they are, then parses those same bytes.
 */
export const releaseStatement = ({ manifest, order, appId, fingerprint }: ReleaseBinding, signingKey: KeyObject) => {
  const payload = Buffer.from(JSON.stringify({ manifest, order, appId, fingerprint }))
  const signature = sign('sha256', Buffer.concat([Buffer.from(releaseStatementContext), payload]), signingKey)
  return new TextEncoder().encode(JSON.stringify({ payload: payload.toString('hex'), signature: signature.toString('hex') }))
}

import { sign, type KeyObject } from 'node:crypto'
import { releaseSignatureEncoding, releaseStatementContext, type ReleaseBinding } from '@protobase/schema/internal'

/** The exact JSON bytes and their detached signature, which the updater verifies before parsing. */
export const releaseStatement = ({ manifest, order, appId, fingerprint }: ReleaseBinding, signingKey: KeyObject) => {
  const bytes = Buffer.from(JSON.stringify({ manifest, order, appId, fingerprint }, null, 2) + '\n')
  const signature = sign('sha256', Buffer.concat([Buffer.from(releaseStatementContext), bytes]), signingKey)
  return { bytes, signature: signature.toString(releaseSignatureEncoding) }
}

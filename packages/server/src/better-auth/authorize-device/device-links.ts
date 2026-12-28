import { createHash } from 'node:crypto'
import { APIError } from 'better-auth/api'
import { generateRandomString } from 'better-auth/crypto'
import type { AuthContext } from '../organizations/store'
import { ownAccount } from '../platform-devices'
import type { SignInRefusal } from '../sign-in-enforcement'
import { bannedNow } from '../token-standing'
import type { DeviceUser } from './current-demand'
import type { DeviceProof } from './device-demand'
import { deviceRecord, linkSeconds } from './device-records'

export const linkEnded: SignInRefusal = { code: 'AUTHORIZE_LINK_ENDED', message: 'This link does not work any more. Ask for a new one.' }

/** What a link to authorize a device stands for: one request of one device of one person. */
export type DeviceLink = {
  accountId: string
  userId: string
  organizationId?: string
  /** The name the device's token gave it. */
  device: string
  /** The device's generation the link belongs to (`DeviceRecord`). */
  generation: string
  /** What its person proved, on the ticket their page gets to choose a role with. */
  proven?: { proof: DeviceProof; factor?: string }
}

export type OpenLink = DeviceLink & { id: string; user: DeviceUser; expiresAt: Date }

// The store keeps a hash, so reading it gives nobody a link.
const linkId = (secret: string) => createHash('sha256').update(secret).digest('base64url')
const identifierOf = (id: string) => `protobase-authorize-link-${id}`

/** Keeps `link` until `expiresAt` and answers its secret, which only whoever gets the link has. */
export const saveLink = async ({ internalAdapter }: AuthContext, link: DeviceLink, expiresAt = new Date(Date.now() + linkSeconds * 1000)) => {
  const secret = generateRandomString(43)
  await internalAdapter.createVerificationValue({ identifier: identifierOf(linkId(secret)), value: JSON.stringify(link), expiresAt })
  return secret
}

/**
 * The link `secret` opens, or `410 AUTHORIZE_LINK_ENDED`: it expired, it or another link of the device was used, the
 * device was signed out, or its person was banned, deleted or secured their account since.
 */
export const readLink = async (context: AuthContext, secret: string): Promise<OpenLink> => {
  const id = linkId(secret)
  const note = await context.internalAdapter.findVerificationValue(identifierOf(id))
  const expiresAt = note && new Date(note.expiresAt)
  if (!expiresAt || expiresAt <= new Date()) throw new APIError('GONE', linkEnded)
  const link = JSON.parse(note.value) as DeviceLink
  const account = await ownAccount(context, link.userId, link.accountId)
  const user = account && (await context.adapter.findOne<DeviceUser>({ model: 'user', where: [{ field: 'id', value: link.userId }] }))
  if (!user || bannedNow(user, new Date()) || (await deviceRecord(context, link.accountId)).generation !== link.generation) throw new APIError('GONE', linkEnded)
  return { ...link, id, user, expiresAt }
}

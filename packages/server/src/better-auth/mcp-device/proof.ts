import { createHash } from 'node:crypto'
import { jwtVerify } from 'jose'
import * as z from 'zod'
import type { SingleUse } from '../../limits/single-use'
import { canonicalJson } from '../../mcp/mcp-call-hash'
import { signInTokenAlgorithms, type IdTokenVerification } from '../sign-in-token'
import { mcpDeviceType } from '../../auth/mcp-device-type'

const name = z.string().min(1)
const target = { provider: name, organization: name.optional() }
export const deviceRequest = z.discriminatedUnion('operation', [
  z.strictObject({ ...target, operation: z.literal('enroll') }),
  z.strictObject({ ...target, operation: z.literal('complete'), challenge: z.uuid() }),
  z.strictObject({ ...target, operation: z.literal('list') }),
  z.strictObject({ ...target, operation: z.literal('call'), tool: name, arguments: z.record(z.string(), z.unknown()) }),
])

export type DeviceRequest = z.infer<typeof deviceRequest>
export type DeviceTarget = { workspace: string; endpoint: string }
export const proofSeconds = 60
export const digest = (value: unknown) => createHash('sha256').update(canonicalJson(value)).digest('base64url')

const claims = z.strictObject({
  iss: name, aud: name, workspace: name, sub: z.string().regex(/^mcp:[\w-]{43}$/), sid: name,
  client: name, person: name, iat: z.int(), exp: z.int(), deadline: z.int(), jti: name,
  purpose: z.literal('mcp-device'), operation: name, tool: name.optional(), digest: name,
  email: name.optional(), email_verified: z.literal(true).optional(), device_name: name.optional(),
})
export type DeviceProof = z.infer<typeof claims>

/** Verify the entire request before reserving its nonce across all instances, including for a pending enrollment. */
export const verifyDeviceProof = async (token: string, verification: IdTokenVerification, target: DeviceTarget, request: DeviceRequest, used: Pick<SingleUse, 'claim'>) => {
  let proof: DeviceProof
  try {
    const { payload, protectedHeader } = await jwtVerify(token, verification.jwks, {
      issuer: verification.issuer, audience: target.endpoint, algorithms: signInTokenAlgorithms(verification.algorithms),
      typ: mcpDeviceType, maxTokenAge: proofSeconds,
    })
    proof = claims.parse(payload)
    if (protectedHeader.typ !== mcpDeviceType || proof.workspace !== target.workspace || proof.operation !== request.operation || proof.digest !== digest(request)) return
    if (proof.tool !== (request.operation === 'call' ? request.tool : undefined)) return
    if (proof.exp > proof.deadline || proof.exp - proof.iat > proofSeconds || proof.iat > Date.now() / 1000) return
    if (request.operation === 'enroll' ? !proof.email || !proof.email_verified : proof.email || proof.email_verified || proof.device_name) return
  } catch {
    return
  }
  return { proof, consume: () => used.claim(digest([mcpDeviceType, proof.iss, proof.jti]), proof.exp * 1000) }
}

import { createRequestStateCodec, type ServerContext } from '@modelcontextprotocol/server'
import type { SingleUse } from '../limits/single-use'

/** How long an approval asked for can be answered: RFC 6749's longest life for a one-time code. */
export const approvalLifetime = 600_000

const purpose = 'mcp.approve'

type Payload = { purpose: typeof purpose; nonce: string; scope: string; call: string; expiresAt: number }

/** An approval asked for: the `requestState` the client echoes with the answer, and the nonce the answer is filed under. */
export type AskedApproval = { state: string; nonce: string }

/**
 * The approvals an MCP server asked for and has not had answered: `ask` mints the state for the call `call` hashes to,
 * in the scope `scope` hashes to, and `check` takes an echoed state back once, resolving to its nonce only when this
 * app minted it for that very call and scope, it is unexpired and no other check took it first, on any instance.
 */
export type McpApprovals = {
  ask: (scope: string, call: string) => Promise<AskedApproval>
  check: (scope: string, call: string, state: unknown) => Promise<string | undefined>
}

export type ApprovalStoreInput = {
  /** The HMAC key, at least 32 bytes. */
  key: Uint8Array
  /** Where each answered nonce is claimed, once for every instance serving the app. */
  used: SingleUse
  now?: () => number
}

const sha256Hex = /^[0-9a-f]{64}$/

const isPayload = (value: unknown): value is Payload => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { purpose: named, nonce, scope, call, expiresAt } = value as Record<string, unknown>
  return named === purpose && typeof nonce === 'string' && nonce !== '' && typeof scope === 'string' && sha256Hex.test(scope) && typeof call === 'string' && sha256Hex.test(call) && typeof expiresAt === 'number' && Number.isFinite(expiresAt)
}

const newNonce = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')

/**
 * An approval store with the key given; `mcpApprovals` is the one a server uses. An ask keeps nothing: the state it
 * mints carries the call, the scope and the expiry under the key's MAC, and a check claims the state's nonce in `used`.
 */
export const approvalStore = ({ key, used, now = () => Date.now() }: ApprovalStoreInput): McpApprovals => {
  // The codec's own expiry, in whole seconds, outlasts `expiresAt`, which is the one that counts.
  const codec = createRequestStateCodec<unknown>({ key, ttlSeconds: approvalLifetime / 1000 })
  return {
    ask: async (scope, call) => {
      const nonce = newNonce()
      const state = await codec.mint({ purpose, nonce, scope, call, expiresAt: now() + approvalLifetime } satisfies Payload)
      return { state, nonce }
    },
    check: async (scope, call, state) => {
      if (typeof state !== 'string') return
      // The codec rejects every state it cannot vouch for, a bad MAC, an expired or a malformed one, and only with an
      // opaque reason: to the caller that is a state that does not count, which asks again. The codec binds nothing to
      // a context, so it reads none.
      const payload = await codec.verify(state, undefined as unknown as ServerContext).catch(() => undefined)
      if (!isPayload(payload) || payload.scope !== scope || now() >= payload.expiresAt) return
      // Claimed before the call is compared, so a state checked for another call is used up, whatever follows.
      if (!(await used.claim(`${purpose}|${payload.nonce}`, payload.expiresAt))) return
      if (payload.call !== call) return
      return payload.nonce
    },
  }
}

const encoder = new TextEncoder()

// The approvals' HMAC key, derived from the app's secret by HKDF, so every instance with the secret has the same one.
const approvalKey = async (secret: string) => {
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode('protobase mcp approvals') }, material, 256))
}

// Read and derive the key only on the first round trip. A failed read can be tried again.
export const withApprovalKey = <T>(secret: () => Promise<string>, open: (key: Uint8Array) => T) => {
  let store: Promise<T> | undefined
  return () =>
    (store ??= secret()
      .then(approvalKey)
      .then(open)
      .catch((error: unknown) => {
        store = undefined
        throw error
      }))
}

/**
 * The approvals of an app's MCP endpoint: built once at startup, with a key derived from the app's secret (`secret`,
 * read when it first asks or checks) and the nonces claimed in `used`, so an approval asked for on one instance is
 * answered on any other, once.
 */
export const mcpApprovals = ({ secret, used }: { secret: () => Promise<string>; used: SingleUse }): McpApprovals => {
  const opened = withApprovalKey(secret, (key) => approvalStore({ key, used }))
  return {
    ask: async (scope, call) => (await opened()).ask(scope, call),
    check: async (scope, call, state) => (await opened()).check(scope, call, state),
  }
}

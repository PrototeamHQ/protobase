import { createRequestStateCodec, type ServerContext } from '@modelcontextprotocol/server'
import type { SingleUse } from '../limits/single-use'
import { formStore, type AskedInput, type Binding, type McpForms } from './mcp-form-store'

/** How long an approval or a tool's form can be answered. */
export const approvalLifetime = 600_000

const purpose = 'mcp.approve'

type Payload = Binding & { purpose: typeof purpose }

/**
 * The approvals an MCP server asked for and has not had answered: `ask` mints the state for the call `call` hashes to,
 * in the scope `scope` hashes to, and `check` takes an echoed state back once, resolving to its nonce only when this
 * app minted it for that very call and scope, it is unexpired and no other check took it first, on any instance.
 */
export type McpApprovals = {
  ask: (scope: string, call: string) => Promise<AskedInput>
  check: (scope: string, call: string, state: unknown) => Promise<string | undefined>
  /** Sealed tool forms, supplied by mcpApprovals. A host with only ask and check supports approvals alone. */
  forms?: McpForms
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
export const approvalStore = ({ key, used, now = () => Date.now() }: ApprovalStoreInput) => {
  // The codec's own expiry, in whole seconds, outlasts `expiresAt`, which is the one that counts.
  const codec = createRequestStateCodec<unknown>({ key, ttlSeconds: approvalLifetime / 1000 })
  const issue = (scope: string, call: string): Binding => ({ nonce: newNonce(), scope, call, expiresAt: now() + approvalLifetime })
  const claim = async (binding: Binding, scope: string, call: string) => {
    if (binding.scope !== scope || now() >= binding.expiresAt) return false
    // A state checked for another call in its own scope is used up, whatever follows.
    return (await used.claim(`${purpose}|${binding.nonce}`, binding.expiresAt)) && binding.call === call
  }
  return {
    forms: formStore(key, issue, claim),
    ask: async (scope, call) => {
      const binding = issue(scope, call)
      const state = await codec.mint({ purpose, ...binding } satisfies Payload)
      return { state, nonce: binding.nonce }
    },
    check: async (scope, call, state) => {
      if (typeof state !== 'string') return
      // The codec rejects every state it cannot vouch for, a bad MAC, an expired or a malformed one, and only with an
      // opaque reason: to the caller that is a state that does not count, which asks again. The codec binds nothing to
      // a context, so it reads none.
      const payload = await codec.verify(state, undefined as unknown as ServerContext).catch(() => undefined)
      if (!isPayload(payload) || !(await claim(payload, scope, call))) return
      return payload.nonce
    },
  } satisfies McpApprovals
}

const encoder = new TextEncoder()

// The approvals' HMAC key, derived from the app's secret by HKDF, so every instance with the secret has the same one.
const approvalKey = async (secret: string) => {
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode('protobase mcp approvals') }, material, 256))
}

/**
 * The approvals of an app's MCP endpoint: built once at startup, with a key derived from the app's secret (`secret`,
 * read when it first asks or checks) and the nonces claimed in `used`, so an approval asked for on one instance is
 * answered on any other, once.
 */
export const mcpApprovals = ({ secret, used }: { secret: () => Promise<string>; used: SingleUse }): McpApprovals => {
  let store: Promise<ReturnType<typeof approvalStore>> | undefined
  // A failed read of the secret is not kept, so the next ask or check reads it again.
  const opened = () =>
    (store ??= secret()
      .then(async (value) => approvalStore({ key: await approvalKey(value), used }))
      .catch((error: unknown) => {
        store = undefined
        throw error
      }))
  return {
    ask: async (scope, call) => (await opened()).ask(scope, call),
    check: async (scope, call, state) => (await opened()).check(scope, call, state),
    forms: {
      ask: async (...args) => (await opened()).forms.ask(...args),
      check: async (...args) => (await opened()).forms.check(...args),
    },
  }
}

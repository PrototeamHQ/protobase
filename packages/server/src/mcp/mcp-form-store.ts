import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import type { JsonValue } from '@protobase/schema'
import type { ToolFormAnswer } from '../assistant/tools'
import { canonicalJson } from './mcp-call-hash'

/** What binds each form or approval to its call, including the nonce claimed on the first answer. */
export type Binding = { nonce: string; scope: string; call: string; expiresAt: number }

/** The requestState the client echoes and the nonce its answer is filed under. */
export type AskedInput = { state: string; nonce: string }

// A form waits for input. A subsequent approval carries that input through the tool's next run.
type Pending = { state: JsonValue } | { answer: ToolFormAnswer; expiresAt: number }
type Sealed = Binding & Pending

export type McpForms = {
  /** Seal the tool's state or a completed answer with a new one-time binding. */
  ask: (scope: string, call: string, pending: Pending) => Promise<AskedInput>
  /** Recover the pending step for this exact call once, while it lasts. */
  check: (scope: string, call: string, state: string) => Promise<Sealed | undefined>
}

export const formPrefix = 'form.'
const maxBytes = 16 * 1024
// Room for the state and, on an approval, the answer, plus binding and encryption overhead. Ciphertext is hex.
const maxLength = 2 * (2 * maxBytes + 1024)

// State and answer content each get the same budget, independent of the envelope carrying them through approval.
export const fitsFormData = (value: unknown) => {
  try {
    return Buffer.byteLength(canonicalJson(value)) <= maxBytes
  } catch {
    return false
  }
}

/** Reuse the approvals' binding and claims, keeping application data confidential even from the client. */
export const formStore = (key: Uint8Array, issue: (scope: string, call: string) => Binding, claim: (binding: Binding, scope: string, call: string) => Promise<boolean>): McpForms => {
  const secret = `protobase mcp forms:${Buffer.from(key).toString('base64url')}`
  return {
    ask: async (scope, call, pending) => {
      const { state, content }: Pick<ToolFormAnswer, 'state' | 'content'> = 'state' in pending ? pending : pending.answer
      if (!fitsFormData(state) || (content !== undefined && !fitsFormData(content))) {
        throw new Error(`MCP form state and answer content must each be JSON of at most ${maxBytes} bytes`)
      }
      const binding = issue(scope, call)
      if ('answer' in pending) binding.expiresAt = Math.min(binding.expiresAt, pending.expiresAt)
      const sealed = await symmetricEncrypt({ key: secret, data: JSON.stringify({ ...pending, ...binding }) })
      return { state: formPrefix + sealed, nonce: binding.nonce }
    },
    check: async (scope, call, state) => {
      if (state.length > maxLength || !state.startsWith(formPrefix)) return
      const data = state.slice(formPrefix.length)
      if (!/^[0-9a-f]+$/.test(data)) return
      const plain = await symmetricDecrypt({ key: secret, data }).catch(() => undefined)
      if (!plain) return
      const pending = JSON.parse(plain) as Sealed
      if (await claim(pending, scope, call)) return pending
    },
  }
}

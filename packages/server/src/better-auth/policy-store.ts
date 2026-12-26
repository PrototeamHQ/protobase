import type { DBAdapter } from 'better-auth'
import { parseSignInPolicy, type SignInPolicy } from './sign-in-policy'

/** Better Auth's model for the sign-in policy: one row per save, the newest applies, the older ones are its history. */
export const signInPolicyModel = 'signInPolicy'

type PolicyRow = SignInPolicy & { id: string; createdAt: Date; createdBy?: string | null }

export type StoredSignInPolicy = { policy: SignInPolicy; savedAt?: string; savedBy?: string }

// How long a process keeps the newest row it read: every sign-in and token request reads the policy, which seldom
// changes. A save through this process applies at once, one through another process within this time.
const keptForMs = 5_000

// The newest row read through each adapter, and until when it is kept: each app's store keeps its own.
const kept = new WeakMap<object, { row: Promise<PolicyRow | undefined>; until: number }>()

const newestRow = (adapter: Pick<DBAdapter, 'findMany'>, fresh: boolean) => {
  const now = Date.now()
  const hit = kept.get(adapter)
  if (!fresh && hit && hit.until > now) return hit.row
  const row = adapter.findMany<PolicyRow>({ model: signInPolicyModel, sortBy: { field: 'createdAt', direction: 'desc' }, limit: 1 }).then(([first]) => first)
  kept.set(adapter, { row, until: now + keptForMs })
  // A failed read is not kept: its caller gets the error, and the next read asks again.
  row.then(undefined, () => kept.get(adapter)?.row === row && kept.delete(adapter))
  return row
}

/**
 * The newest saved policy, or the app's default (see `appSignInPolicy`) when none was saved. A row that no longer parses
 * counts as none. The row is read at most once every 5 seconds per adapter unless the caller asks for a fresh read.
 */
export const readSignInPolicy = async (adapter: Pick<DBAdapter, 'findMany'>, appDefault: SignInPolicy, fresh = false): Promise<StoredSignInPolicy> => {
  const row = await newestRow(adapter, fresh)
  const policy = row && parseSignInPolicy(row)
  if (!policy) return { policy: appDefault }
  return { policy, savedAt: new Date(row.createdAt).toISOString(), ...(row.createdBy && { savedBy: row.createdBy }) }
}

/** Saves a policy, which the next read through the same adapter applies. */
export const saveSignInPolicy = async (adapter: Pick<DBAdapter, 'create'>, policy: SignInPolicy, savedBy: string) => {
  await adapter.create({ model: signInPolicyModel, data: { ...policy, createdAt: new Date(), createdBy: savedBy } })
  kept.delete(adapter)
}

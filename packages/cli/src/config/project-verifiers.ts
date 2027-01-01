import type { AuthHooks } from '@protobase/server'
import { senderVerifierList } from '@protobase/server/internal/project'
import type { MergedConfig } from './merge-config'

// The config reader and the running app share one registration of the project's sender verifiers.
const load = async (config: MergedConfig) => {
  const hooks = await config.authFiles?.module('auth/hooks.ts')?.() as AuthHooks | undefined
  const list = senderVerifierList()
  hooks?.senderVerifiers?.(list.add_verifier)
  const verifiers = list.freeze()
  const registered: AuthHooks | undefined = hooks?.senderVerifiers
    ? { ...hooks, senderVerifiers: (add) => verifiers.forEach(add) }
    : hooks
  return { hooks: registered, senderVerification: verifiers.length > 0 }
}

const registrations = new WeakMap<MergedConfig, ReturnType<typeof load>>()

export const projectVerifiers = (config: MergedConfig) => {
  let registration = registrations.get(config)
  if (!registration) {
    registration = load(config)
    registrations.set(config, registration)
  }
  return registration
}

export const senderVerificationOn = async (config: MergedConfig) =>
  Boolean(config.auth && config.auth.personalMail !== undefined && (await projectVerifiers(config)).senderVerification)

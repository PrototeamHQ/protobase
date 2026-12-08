import type { ModuleId } from './names/modules'

/**
 * The platform sign-in providers the app offers, and a note for each it leaves out: one that signs in devices while
 * their module is off, as the store then has no tables for them. Only one from the environment can, since one of
 * `signInProviders` with `devices: true` turns the module on. A provider of devices signs in by token alone, so leaving
 * it out takes nothing else away: its tokens are refused as those of any provider without token sign-in.
 */
export const withoutDeviceSignIn = <Provider extends { provider: string; devices: boolean }>(providers: Provider[], modules: readonly ModuleId[]) => {
  if (modules.includes('platform_devices')) return { offered: providers, notes: [] }
  const notes = providers.filter(({ devices }) => devices).map(({ provider }) => `The platform sign-in provider "${provider}" signs in devices, which auth.signInDevices turns on, so the app does not offer it: to offer it, turn on auth.signInDevices in protobase.config.ts, then record its steps with \`protobase migration\` and apply them with \`protobase migrate\``)
  return { offered: providers.filter(({ devices }) => !devices), notes }
}

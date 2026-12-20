import type { PageModel, ShellModel, SignInPrefill } from '@protobase/layout'
import { claim } from '../plugins/server/claimed-names'

// The app's shell and each server plugin's, joined in order: the app's trees and actions first, then each plugin's. An
// action name, a read's name, a field of the sign-in form to fill in, or an address parameter to redeem, is one source's.

/** One `shell(...)` and who declared it, for errors. */
export type LabeledShell = { shell: ShellModel; label: string }

/** The shell of an app that declares none. */
export const emptyShell = (): ShellModel => ({ topBar: [], topBarEnd: [], banner: [], actions: [], data: {}, signIn: {} })

/** The shells joined, in their order; a name two of them hold stops startup, naming both. */
export const joinShells = (shells: readonly LabeledShell[]): ShellModel => {
  const actions = new Map<string, string>()
  const fields = new Map<string, string>()
  const params = new Map<string, string>()
  const reads = new Map<string, string>()
  const signInReads = new Map<string, string>()
  const joined = emptyShell()
  for (const { shell, label } of shells) {
    for (const action of shell.actions) claim(actions, 'shell action', action.name, label)
    for (const name of Object.keys(shell.data)) claim(reads, 'shell read', name, label)
    for (const field of Object.keys(shell.signIn.prefill ?? {})) claim(fields, 'sign-in field to fill in', field, label)
    for (const redeem of shell.signIn.redeem ?? []) claim(params, 'address parameter to redeem', redeem.param, label)
    for (const name of Object.keys(shell.signIn.data ?? {})) claim(signInReads, 'sign-in page read', name, label)
    joined.topBar.push(...shell.topBar)
    joined.topBarEnd.push(...(shell.topBarEnd ?? []))
    joined.banner.push(...shell.banner)
    joined.actions.push(...shell.actions)
    Object.assign(joined.data, shell.data)
    const prefill: SignInPrefill = { ...joined.signIn.prefill, ...shell.signIn.prefill }
    joined.signIn = {
      ...(Object.keys(prefill).length > 0 && { prefill }),
      ...((joined.signIn.redeem || shell.signIn.redeem) && { redeem: [...(joined.signIn.redeem ?? []), ...(shell.signIn.redeem ?? [])] }),
      ...((joined.signIn.notices || shell.signIn.notices) && { notices: [...(joined.signIn.notices ?? []), ...(shell.signIn.notices ?? [])] }),
      ...((joined.signIn.data || shell.signIn.data) && { data: { ...joined.signIn.data, ...shell.signIn.data } }),
    }
  }
  return joined
}

/** The shell's trees as pages, for the checks that read every tree of a page alike, such as frames and texts. */
export const shellTrees = (shell: ShellModel): PageModel[] =>
  [...shell.topBar, ...(shell.topBarEnd ?? []), ...shell.banner].map((tree, index) => ({ name: `shell-${index}`, title: '', tree }))

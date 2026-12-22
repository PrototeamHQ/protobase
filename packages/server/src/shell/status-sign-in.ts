import type { DialogModel, SignInOptions } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import type { SignInStatus } from '../better-auth/status-route'

/**
 * The shell's sign-in options as the auth status gives them, each function to redeem with, and each read the page
 * makes, at its path below `systemPath`, as the functions are served, with the actions its notices run (`run`), as
 * someone not signed in gets them, and the dialogs they open; `undefined` without any.
 */
export const statusSignIn = (signIn: SignInOptions, systemPath: string, run: { actions: ActionModel[]; dialogs: DialogModel[] } = { actions: [], dialogs: [] }): SignInStatus | undefined => {
  const { prefill, redeem, notices, data } = signIn
  if (!prefill && !redeem && !notices) return
  const reads = data && Object.entries(data).map(([name, read]) => [name, { path: `${systemPath}/functions/${read.function}`, ...(read.query && { query: Object.fromEntries(Object.entries(read.query).map(([key, value]) => [key, String(value)])) }) }] as const)
  return {
    ...(prefill && { prefill }),
    ...(redeem && { redeem: redeem.map(({ param, function: name }) => ({ param, path: `${systemPath}/functions/${name}` })) }),
    ...(notices && { notices }),
    ...(reads && reads.length > 0 && { data: Object.fromEntries(reads) }),
    ...(run.actions.length > 0 && { actions: run.actions, dialogs: run.dialogs }),
  }
}

import type { SignInOptions } from '@protobase/layout'
import type { SignInStatus } from '../better-auth/status-route'

/** The shell's sign-in options as the auth status gives them, each function to redeem with at its path below `systemPath`, as the functions are served; `undefined` without any. */
export const statusSignIn = (signIn: SignInOptions, systemPath: string): SignInStatus | undefined => {
  const { prefill, redeem, notices } = signIn
  if (!prefill && !redeem && !notices) return
  return {
    ...(prefill && { prefill }),
    ...(redeem && { redeem: redeem.map(({ param, function: name }) => ({ param, path: `${systemPath}/functions/${name}` })) }),
    ...(notices && { notices }),
  }
}

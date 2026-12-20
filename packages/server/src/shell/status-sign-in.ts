import type { SignInOptions } from '@protobase/layout'
import type { SignInStatus } from '../better-auth/status-route'

/**
 * The shell's sign-in options as the auth status gives them, each function to redeem with, and each read the page
 * makes, at its path below `systemPath`, as the functions are served; `undefined` without any.
 */
export const statusSignIn = (signIn: SignInOptions, systemPath: string): SignInStatus | undefined => {
  const { prefill, redeem, notices, data } = signIn
  if (!prefill && !redeem && !notices) return
  const reads = data && Object.entries(data).map(([name, read]) => [name, { path: `${systemPath}/functions/${read.function}`, ...(read.query && { query: Object.fromEntries(Object.entries(read.query).map(([key, value]) => [key, String(value)])) }) }] as const)
  return {
    ...(prefill && { prefill }),
    ...(redeem && { redeem: redeem.map(({ param, function: name }) => ({ param, path: `${systemPath}/functions/${name}` })) }),
    ...(notices && { notices }),
    ...(reads && reads.length > 0 && { data: Object.fromEntries(reads) }),
  }
}

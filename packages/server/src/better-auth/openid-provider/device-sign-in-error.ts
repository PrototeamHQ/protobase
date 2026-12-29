const problems = {
  DEVICE_SIGNED_OUT: 'This device was signed out. Connect a new device.',
  SIGN_IN_METHOD_FORBIDDEN: 'This app does not allow sign-in through the provider.',
  ROLE_NOT_HELD: 'You hold no role in the app.',
  SIGN_IN_FAILED: 'The app refused device sign-in.',
}

export const isProblem = (code: unknown): code is keyof typeof problems => typeof code === 'string' && Object.hasOwn(problems, code)

/** A refusal the provider can display to the person. */
export class DeviceSignInError extends Error {
  constructor(readonly code: keyof typeof problems) {
    super(problems[code])
  }
}

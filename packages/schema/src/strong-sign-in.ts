/** Where the app answers when the caller's own sign-in last proved a passkey or a second step, under its API's system path. */
export const strongSignInPath = (systemPath: string) => `${systemPath}/strong-sign-in`

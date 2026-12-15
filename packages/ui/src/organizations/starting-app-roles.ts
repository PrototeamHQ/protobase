/**
 * The app roles an invitation form starts with, and goes back to after each send: the app's `invitationAppRoles` that
 * the inviter may give. One they may not give is left out, since its box would be locked on and every send refused.
 */
export const startingAppRoles = (defaults: readonly string[] | undefined, grantable: ReadonlySet<string>) => (defaults ?? []).filter((name) => grantable.has(name))

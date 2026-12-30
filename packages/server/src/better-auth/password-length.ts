// The lengths the app requires of every new password: here for sign-up and invitations, and as Better Auth's
// minPasswordLength and maxPasswordLength (create-auth.ts) for its sign-up and reset. Sign-in checks only the maximum.
export const passwordLength = { min: 12, max: 128 }

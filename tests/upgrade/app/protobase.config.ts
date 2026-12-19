// The app CI upgrades from the default branch's Protobase to a pull request's (tests/upgrade/upgrade.sh): every feature
// that keeps a schema of its own in the app's database is on, so a change to any of those schemas is upgraded. A
// feature added later that keeps one is turned on here too.
export default {
  url: 'http://localhost:5173',
  auth: {
    roles: { admin: 'Admin', editor: 'Editor' },
    organizations: { enabled: true, default: { id: 'main', name: 'Main', slug: 'main' }, existingUsersRole: 'editor' },
    personalAccessTokens: { prefix: 'upgrade_' },
    // Personal mail keeps the From addresses people enter; nothing signs in, so the client is a stand-in.
    socialProviders: { google: { clientId: 'upgrade.apps.googleusercontent.com', clientSecret: 'upgrade' } },
    personalMail: ['gmail'],
    encryptOAuthTokens: true,
    mcp: true,
    // Device sign-in keeps its own tables; no provider of the environment signs in here.
    signInDevices: true,
    // Consent to analytics keeps its own columns on the users; nothing is recorded here.
    analytics: { posthog: { key: 'phc_upgrade', host: 'https://eu.i.posthog.com' } },
  },
  webhooks: {},
  workflows: {},
  notifications: {},
  status: {},
  calls: { backend: { kind: 'peer' }, processes: 'many' },
  realtime: { processes: 'many', sqlSends: true },
  userTables: true,
}

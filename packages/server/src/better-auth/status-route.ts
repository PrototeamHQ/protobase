import { Hono } from 'hono'
import type { DialogModel, SignInNotice, SignInPrefill } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import type { Locale } from '@protobase/schema/internal'
import type { PluginRef } from '../plugins/plugin-settings'
import type { AdminAuth } from './create-auth'
import { signInPasskeyDomains } from './passkey-domain'
import { readSignInPolicy } from './policy-store'
import { roleLabels } from './roles/role-labels'
import { effectiveSignInPolicy } from './sign-in-policy'
import { hasUsers } from './users'

/**
 * The sign-in page's options as the status gives them: each code to redeem with the path of the function that trades it,
 * and each read of a public function the page makes, by name, at its path with its query, which notices' `when` reads.
 */
export type SignInStatus = { prefill?: SignInPrefill; redeem?: Array<{ param: string; path: string }>; notices?: SignInNotice[]; data?: Record<string, { path: string; query?: Record<string, string> }>; actions?: ActionModel[]; dialogs?: DialogModel[] }

/**
 * `GET {authBase}/status`: `needsAdmin` while the admin store has no user, so a login page can say how to create one,
 * with `firstAdminUrl` then, the platform's page where it is added, when the platform names one (see `firstAdminUrl`);
 * `signInMethods`, the ways to sign in the sign-in policy leaves on (`password`, `emailCode`, `passkey`), so it offers
 * only those; `passwordReset` when reset mail can be sent and passwords are on, so it offers "Forgot password?" only
 * then; `signInFirst: 'emailCode'` when the app has the sign-in page lead with an emailed code and the policy leaves both it and passwords on; `changeEmail` when mail can be sent, so the account page offers to change the address with an emailed code; `accountDeletion` when people may delete their own account, so the account page offers it; `signUp` when the app has open sign-up, so it offers "Create an account", with `signUpFields`, what it asks for; the ids of the `socialProviders` people can sign in with, so it offers "Continue with GitHub" when `github` is
 * one; `platformProviders`, the id and name of each of the platform's providers among them, `hidden` for one the account page does not connect and `button: false` for one the sign-in page shows no button for, which a sign-in link still starts; `tokenProviders`, the ids of the platform's providers that take token sign-in, those by token alone too, so a client knows where an ID token it holds signs in before it posts one; `deviceLinks` when a platform provider's accounts are devices, which the account page lists with them (`GET /account/device-links`); `samlProviders`, the id and name of each SAML provider, when the app has any; `staffSignIn`, the
 * operator provider's name, when staff can sign in as people; `passkeyDomains`, when people have passkeys for more than
 * one of the app's hosts, the RP IDs a passkey sign-in can ask for, the passkey domain first; with organizations, who may create them and the roles
 * with their labels, `membership` for those a member can hold, and the roles each one's holders may also give; and
 * `anonymous` when the project's anonymous role reads a resource, so the admin app opens for visitors before anyone signs in; `mcp` when MCP clients can connect, with the `url` of its endpoint, so the account page shows that address and lists the connected clients; `personalAccessTokens` when people may make them, so the account page lists theirs; `personalMail`, the mail providers people may link their mailbox with, each with the sign-in provider it links through, the scopes it needs to send, the optional scopes the app adds to the link (`optionalScopes`) and the authorization parameters of the link, so the account page offers "Link Gmail"; and
 * `plugins`, those the app loads before sign-in (see `PluginOption`); and `locale`, the language `options.locale` puts
 * the screens in, so the sign-in screens and public forms, which come before `/meta`, are in it too; `appName` and
 * `appIcon`, the app's name and the path of its own icon when it has one, which those screens show as `/meta` names them;
 * `runsOnNote` when the host has the sign-in page end on the "Runs on Protobase" note (see `readRunsOnNote`); and
 * `signIn`, the sign-in page's options the app's shell declares, the same for everyone (see `shell()`).
 */
export const statusRoute = (auth: AdminAuth, { anonymous = false, plugins = [], locale, firstAdminUrl, appName, appIcon, runsOnNote = false, signIn }: { anonymous?: boolean; plugins?: PluginRef[]; locale?: Locale; firstAdminUrl?: string; appName?: string; appIcon?: string; runsOnNote?: boolean; signIn?: SignInStatus } = {}) => {
  const app = new Hono()
  app.get('/status', async (c) => {
    const context = await auth.$context
    const policy = effectiveSignInPolicy((await readSignInPolicy(context.adapter, auth.signInPolicy)).policy, { mail: auth.mail })
    const signInMethods = [...(policy.password === 'allowed' ? ['password'] : []), ...(policy.emailCode === 'allowed' ? ['emailCode'] : []), ...(policy.passkey !== 'forbidden' ? ['passkey'] : [])]
    const staffSignIn = auth.operator && policy.staffAccess !== 'forbidden' ? auth.operator : undefined
    // A platform provider whose settings could not be read at startup is not registered, and so not offered; nor is
    // one that signs in by token alone, whose pages nobody is sent to.
    const registered = (provider: string) => context.socialProviders.some(({ id }) => id === provider)
    const platformProviders = policy.platformSignIn === 'allowed' ? auth.platformSignIn.filter(({ pages, provider }) => pages && registered(provider)).map(({ provider, name, hidden, button }) => ({ provider, name, ...(hidden && { hidden }), ...(!button && { button: false }) })) : []
    const socialProviders = [...auth.socialProviders, ...platformProviders.map(({ provider }) => provider)]
    const tokenProviders = policy.platformSignIn === 'allowed' ? auth.platformSignIn.filter(({ tokens }) => tokens).map(({ provider }) => provider) : []
    const passkeyDomains = signInMethods.includes('passkey') ? await signInPasskeyDomains(context.adapter, auth.passkeyDomain, auth.origins) : []
    const needsAdmin = !(await hasUsers(auth))
    return c.json({
      needsAdmin,
      ...(needsAdmin && firstAdminUrl && { firstAdminUrl }),
      signInMethods,
      passwordReset: auth.passwordReset && policy.password === 'allowed',
      ...(auth.signInFirst === 'emailCode' && signInMethods.includes('emailCode') && signInMethods.includes('password') && { signInFirst: 'emailCode' }),
      ...(auth.mail && { changeEmail: true }),
      ...(auth.accountDeletion && { accountDeletion: true }),
      ...(auth.signUp && { signUp: true, signUpFields: auth.signUpFields }),
      socialProviders,
      ...(platformProviders.length > 0 && { platformProviders }),
      ...(tokenProviders.length > 0 && { tokenProviders }),
      ...(auth.platformSignIn.some(({ devices }) => devices) && { deviceLinks: true }),
      ...(auth.samlProviders.length > 0 && { samlProviders: auth.samlProviders }),
      ...(staffSignIn && { staffSignIn }),
      ...(passkeyDomains.length > 1 && { passkeyDomains }),
      ...(anonymous && { anonymous }),
      ...(auth.mcp && { mcp: { url: auth.mcp.resource } }),
      ...(auth.personalAccessTokens && { personalAccessTokens: true }),
      ...(auth.personalMail.length > 0 && { personalMail: auth.personalMail.map(({ id, name, signInProvider, scopes, addedScopes, linkParams }) => ({ id, name, provider: signInProvider, scopes, ...(addedScopes.length > 0 && { optionalScopes: addedScopes }), params: linkParams })) }),
      ...(plugins.length > 0 && { plugins }),
      ...(locale && { locale }),
      ...(appName && { appName }),
      ...(appIcon && { appIcon }),
      ...(runsOnNote && { runsOnNote }),
      ...(signIn && { signIn }),
      ...(auth.organizations && {
        organizations: {
          create: auth.organizations.create,
          roles: roleLabels(auth.roleDefinitions),
          ...(auth.organizations.options.names && { names: auth.organizations.options.names }),
          ...(auth.organizations.options.createDescription && { createDescription: auth.organizations.options.createDescription }),
          ...(auth.organizations.invitationAppRoles.length > 0 && { invitationAppRoles: auth.organizations.invitationAppRoles }),
          ...(auth.organizations.options.sidebarInvite && { sidebarInvite: true }),
        },
      }),
    })
  })
  return app
}

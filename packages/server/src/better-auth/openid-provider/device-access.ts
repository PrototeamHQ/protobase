import { forbidden } from '../../problem'
import type { Session } from '../../types'
import type { AdminAuth } from '../create-auth'
import { mcpScope } from '../mcp/mcp-plugins'
import { clientPolicies } from '../oauth/client-policy'
import { deviceConnection, liveSession } from '../oauth/session-consent'
import type { AuthContext } from '../organizations/store'
import { matchesAudience, type AudiencePattern } from './audience-patterns'
import { issueDeviceToken, type DeviceTokenOptions } from './device-tokens'
import { chooseDeviceRole, sendDeviceCode, signInDevice, verifyDeviceCode } from './sign-in-device'

type Target = Pick<DeviceTokenOptions, 'audience' | 'deviceName'>
type Device = Target & { consentId?: string }
type SignIn<Options> = Options & { provider: string }
type Source = 'function' | 'mcp'
type Kind = 'sign-in' | 'access'

type ProviderDevices<Options extends Device> = {
  /** Start sign-in at the receiving app through its named provider. */
  signInDevice: (options: SignIn<Options>) => ReturnType<typeof signInDevice>
  /** Ask the app to send the code for a pending email step. */
  sendDeviceCode: (options: SignIn<Options>, challenge: string) => Promise<void>
  /** Check the code at the app and continue sign-in. */
  verifyDeviceCode: (options: SignIn<Options>, challenge: string, method: 'otp' | 'totp', code: string) => ReturnType<typeof verifyDeviceCode>
  /** Finish a pending role choice with one of the offered role names. */
  chooseDeviceRole: (options: SignIn<Options>, challenge: string, role: string) => ReturnType<typeof chooseDeviceRole>
  /** Issue an ID token for sign-in or a short-lived MCP access token for a connection. */
  issueDeviceToken: (...args: [options: Options, kind: Kind] | [options: Target, kind: 'sign-in']) => Promise<string>
}

export type FunctionProvider = ProviderDevices<Target & { consentId: string }>
export type ToolProvider = ProviderDevices<Target & { consentId?: never }>
export type DeviceProvider = (session: Session, source: Source) => ProviderDevices<Device>

const off = async (): Promise<never> => { throw new Error('Device sign-in requires auth.openIdProvider in protobase.config.ts') }
export const noProvider = Object.freeze({ signInDevice: off, sendDeviceCode: off, verifyDeviceCode: off, chooseDeviceRole: off, issueDeviceToken: off })

type Sessions = {
  browser: (userId: string, sessionId: string) => Promise<boolean | null>
  connection: (userId: string, consentId: string) => ReturnType<typeof deviceConnection>
}

const refused = () => forbidden('device-connection-required', 'Sign in as yourself and use your own live MCP connection')

// Capture the caller before handing the context to app code. Only a browser may select a consent,
// and only a browser asking for its own ID token may act without one.
export const deviceCaller = (session: Session, source: Source, audiences: AudiencePattern[], sessions: Sessions) => {
  const { client, signIn, user } = session
  const userId = String(user.id)
  const browserId = source === 'function' && !client && signIn?.staff === false ? signIn.session : undefined
  const toolConsent = source === 'mcp' && !signIn && client?.scopes.includes(mcpScope) ? client.consentId : undefined
  const clientId = client?.id
  const denied = session.anonymous || session.accessToken || user.id == null || !userId
  return async ({ audience, deviceName, consentId }: Device, ownIdToken = false): Promise<DeviceTokenOptions> => {
    if (denied || (!browserId && !toolConsent)) throw refused()
    if (source === 'mcp' && consentId !== undefined) throw refused()
    if (typeof audience !== 'string' || !matchesAudience(audiences, audience)) throw forbidden('device-audience', 'A device needs an allowed app origin')
    if (browserId) {
      if (!await sessions.browser(userId, browserId)) throw refused()
      if (ownIdToken && consentId === undefined) return { audience, deviceName, userId, sessionId: browserId, connectionId: `browser:${browserId}` }
    }
    const connectionId = toolConsent ?? consentId
    if (typeof connectionId !== 'string' || !connectionId) throw refused()
    const connection = await sessions.connection(userId, connectionId)
    if (!connection || (toolConsent && connection.clientId !== clientId)) throw refused()
    return { audience, deviceName, userId, sessionId: connection.sessionId, connectionId }
  }
}

/** Bind only the five provider operations. Opening a context never reads the auth store. */
export const deviceProvider = (auth: AdminAuth | undefined): DeviceProvider | undefined => {
  if (!auth?.openIdProvider) return
  const context = () => auth.$context as unknown as Promise<AuthContext>
  const policies = auth.mcp && clientPolicies({ mcp: auth.mcp, openId: auth.mcp.openId })
  const sessions: Sessions = {
    browser: async (user, id) => liveSession((await context()).adapter, user, id),
    connection: async (user, id) => policies && deviceConnection(await context(), policies, user, id),
  }
  return (session, source) => {
    const resolve = deviceCaller(session, source, auth.deviceAudiences, sessions)
    const signIn = async (options: SignIn<Device>) => ({ ...await resolve(options), provider: options.provider })
    return {
      signInDevice: async (options) => signInDevice(auth, await signIn(options)),
      sendDeviceCode: async (options, challenge) => sendDeviceCode(auth, await signIn(options), challenge),
      verifyDeviceCode: async (options, challenge, method, code) => verifyDeviceCode(auth, await signIn(options), challenge, method, code),
      chooseDeviceRole: async (options, challenge, role) => chooseDeviceRole(auth, await signIn(options), challenge, role),
      issueDeviceToken: async (options, kind) => {
        if (kind !== 'sign-in' && kind !== 'access') throw new TypeError("Expected 'sign-in' or 'access'")
        return issueDeviceToken(auth, await resolve(options, kind === 'sign-in'), kind)
      },
    }
  }
}

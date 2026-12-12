import { SignJWT } from 'jose'

// Supabase Auth's HTTP API, as tests/supabase-auth/stack.sh starts it: its own sign-up, password and one-time-code
// sign-in, and its admin endpoints, which take a service_role token signed with its JWT secret.

export type Answer = { status: number; body: Record<string, any> }

export const authApi = (url: string, jwtSecret: string) => {
  const serviceToken = () => new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(jwtSecret))

  const call = async (method: string, path: string, body: unknown, token?: string): Promise<Answer> => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    })
    return { status: response.status, body: (await response.json()) as Record<string, any> }
  }

  return {
    /** Signs up, which confirms the address at once (GOTRUE_MAILER_AUTOCONFIRM). */
    signUp: (email: string, password: string, data: Record<string, unknown>) => call('POST', '/signup', { email, password, data }),
    passwordSignIn: (email: string, password: string) => call('POST', '/token?grant_type=password', { email, password }),
    /** Signs in by the one-time code Supabase Auth would email: the admin API makes the code, `/verify` takes it. */
    codeSignIn: async (email: string) => {
      const link = await call('POST', '/admin/generate_link', { type: 'magiclink', email }, await serviceToken())
      if (link.status !== 200) return link
      return call('POST', '/verify', { type: 'email', email, token: link.body.email_otp })
    },
    /** Changes the user's own metadata, as supabase.auth.updateUser does with their session. */
    updateOwnUser: (accessToken: string, data: Record<string, unknown>) => call('PUT', '/user', { data }, accessToken),
    ban: async (id: string, duration: string) => call('PUT', `/admin/users/${id}`, { ban_duration: duration }, await serviceToken()),
    /** A confirmed user the admin API creates, without a password. */
    createUser: async (email: string, data: Record<string, unknown>) => call('POST', '/admin/users', { email, email_confirm: true, user_metadata: data }, await serviceToken()),
  }
}

export type AuthApi = ReturnType<typeof authApi>

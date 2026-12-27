import { tryGetCurrentAuthEndpointContext } from '@better-auth/core/context'
import type { BetterAuthPlugin, DBAdapter } from 'better-auth'
import { createAuthEndpoint, sensitiveSessionMiddleware } from 'better-auth/api'
import * as z from 'zod'

export const connectionTokenPrefix = 'mcp:'
export const connectionToken = (revision: string) => connectionTokenPrefix + revision
export const isConnectionToken = (value: unknown) => typeof value === 'string' && value.startsWith(connectionTokenPrefix)

// Connection rows remain in the store even if the app turns its OAuth provider off. Refuse them
// at the adapter shared by cookie sessions and server-side token sign-in, in every configuration.
// Reads by id and bulk sign-out still need the rows. Device lists get only a revocation handle.
export const sessionCredentials = () => ({
  id: 'protobase-session-credentials',
  endpoints: {
    endConnectionSession: createAuthEndpoint('/account/end-connection', {
      method: 'POST', use: [sensitiveSessionMiddleware], body: z.object({ id: z.string().min(1) }),
    }, async (ctx) => {
      await ctx.context.adapter.deleteMany({ model: 'session', where: [
        { field: 'id', value: ctx.body.id }, { field: 'userId', value: ctx.context.session.user.id },
        { field: 'token', operator: 'starts_with', value: connectionTokenPrefix },
      ] })
      return ctx.json({ status: true })
    }),
  },
  init: (ctx) => {
    const session = (model: string) => model === 'session' || model === ctx.tables.session?.modelName
    const guard = <A extends Omit<DBAdapter, 'transaction'>>(base: A): A => ({
      ...base,
      findOne: (input) => {
        if (session(input.model) && input.where.some(({ field, value }) => field === 'token' && isConnectionToken(value))) return Promise.resolve(null)
        return base.findOne(input)
      },
      findMany: async <T>(input: Parameters<DBAdapter['findMany']>[0]) => {
        const rows = await base.findMany<T>(input)
        if (!session(input.model)) return rows
        const path = tryGetCurrentAuthEndpointContext()?.path
        if (input.where?.some(({ field }) => field === 'token')) return rows.filter((row) => !isConnectionToken((row as { token?: string }).token))
        if (path !== '/list-sessions' && path !== '/admin/list-user-sessions') return rows
        return rows.map((row) => {
          const { token, ...device } = row as { token: string; id: string }
          return isConnectionToken(token) ? { ...device, revokeId: `connection:${device.id}` } as T : row
        })
      },
    })
    const base = ctx.adapter
    const adapter: DBAdapter = {
      ...guard(base),
      transaction: (callback) => base.transaction((trx) => callback(guard(trx))),
    }
    return { context: { adapter } }
  },
}) satisfies BetterAuthPlugin

import { z } from 'zod'
import { checkMigrationRecord, passwordLength } from '@protobase/server'
import { isExistingUser, UserRoleError } from '@protobase/server/internal'
import { runtimeModel } from '@protobase/server/internal/migrations'
import type { UsersCreateAnswer, UsersCreateInput } from '../operations'
import { withUserCommandAuth, type LoadUserCommandConfig } from '../users/command-auth'
import { createUserCommand, type UsersApi } from '../users/commands'
import { usersApi } from '../users/users-api'
import { protobaseVersion } from '../version/version'

export const usersCreateInput = z.strictObject({
  email: z.email(),
  name: z.string().optional(),
  role: z.string().min(1).optional(),
  password: z.string().min(passwordLength.min).max(passwordLength.max).optional(),
  generatePassword: z.boolean().optional(),
}).refine((input) => !input.generatePassword || input.password === undefined)

const createUser = async (api: UsersApi, input: UsersCreateInput): Promise<UsersCreateAnswer> => {
  const { password, generatePassword = false, ...user } = input
  try {
    const created = await createUserCommand(api, { ...user, passwordStdin: false, generatePassword }, { supplied: password })
    return { created: true, id: created.id, role: created.role, ...(created.generatedPassword && { password: created.generatedPassword }) }
  } catch (error) {
    if (isExistingUser(error)) return { created: false }
    if (error instanceof UserRoleError) return { error: error.message, code: error.code, roles: error.roles }
    throw error
  }
}

export const createBundleUser = (load: LoadUserCommandConfig, input: UsersCreateInput) =>
  withUserCommandAuth(load, async (auth, { db }) => {
    // Only the auth store is needed. Leave resources, pages and jobs unloaded.
    await checkMigrationRecord(db, runtimeModel(auth, {}), protobaseVersion)
    return createUser(usersApi(auth), input)
  })

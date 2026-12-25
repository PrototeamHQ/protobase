import { expect, it } from 'vitest'
import { defineConfig } from './index'

it('types the directory from role names declared in the same config', () => {
  const list = defineConfig({ auth: { roles: ['staff', 'customer'], people: ['staff'] } })
  expect(list.auth).toEqual({ roles: ['staff', 'customer'], people: ['staff'] })
  const labeled = defineConfig({ auth: { roles: { staff: 'Staff' }, people: ['admin', 'staff'] } })
  expect(labeled.auth).toEqual({ roles: { staff: 'Staff' }, people: ['admin', 'staff'] })
  const fromEnv = defineConfig(() => ({ auth: { roles: ['staff', 'customer'], people: ['staff'] } }))
  expect(typeof fromEnv).toBe('function')

  // @ts-expect-error The audience cannot name a role the app does not define.
  defineConfig({ auth: { roles: ['staff'], people: ['missing'] } })
  // @ts-expect-error Only the built-in roles are available without auth.roles.
  defineConfig({ auth: { people: ['missing'] } })
})

import { expect, it } from 'vitest'
import { defineConfig } from './index'

it('preserves directory roles in both forms of the app config', async () => {
  const list = defineConfig({ auth: { roles: ['staff', 'customer'], people: ['staff'] } })
  expect(list.auth).toEqual({ roles: ['staff', 'customer'], people: ['staff'] })
  const labeled = defineConfig({ auth: { roles: { staff: 'Staff' }, people: ['admin', 'staff'] } })
  expect(labeled.auth).toEqual({ roles: { staff: 'Staff' }, people: ['admin', 'staff'] })
  const fromEnv = defineConfig(({ env }) => env.STAFF
    ? { auth: { roles: ['staff'], people: ['staff'] } }
    : { auth: { roles: { customer: 'Customer' }, people: ['customer'] } })
  expect((await fromEnv({ command: 'dev', root: '/', env: { STAFF: 'true' } })).auth).toEqual({ roles: ['staff'], people: ['staff'] })
  expect((await fromEnv({ command: 'dev', root: '/', env: {} })).auth).toEqual({ roles: { customer: 'Customer' }, people: ['customer'] })
})

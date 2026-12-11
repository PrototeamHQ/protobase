import { describe, expect, it } from 'vitest'
import { devDatabase } from './dev-database'

// The paths that start no PostgreSQL; packages/cli/tests/dev/dev-own-postgres.portable.test.ts runs the others.
describe('devDatabase', () => {
  const out = () => undefined

  it("serves the URL the variable holds, with no line of the project's own PostgreSQL", async () => {
    process.env.PROTOBASE_TEST_DEV_URL = 'postgres://elsewhere/app'
    const database = await devDatabase('PROTOBASE_TEST_DEV_URL', '/project', out)
    expect(database.url).toBe('postgres://elsewhere/app')
    expect(database.line).toBe('')
    delete process.env.PROTOBASE_TEST_DEV_URL
  })

  it('requires a variable named with --env to be set', async () => {
    await expect(devDatabase('PROTOBASE_TEST_UNSET_URL', '/project', out)).rejects.toThrow(
      "PROTOBASE_TEST_UNSET_URL is not set; add it to .env, or leave out --env to run the project's own PostgreSQL",
    )
  })
})

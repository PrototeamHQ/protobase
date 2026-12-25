import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => [] as string[])
const preflight = vi.hoisted(() => vi.fn(async () => ({})))

vi.mock('./dev/env', () => ({ loadNearestEnvFile: () => calls.push('env') }))
vi.mock('./modules/preflight', () => ({ loadModulesForCommand: preflight }))
vi.mock('./doctor/run', () => ({ runDoctor: async () => ({ errors: 0 }) }))
vi.mock('./doctor/run-without-database', () => ({
  runDoctorWithoutDatabase: async () => {
    calls.push('doctor')
    return { errors: 0 }
  },
}))

const { program } = await import('./main')

describe('protobase doctor --without-database', () => {
  afterEach(() => {
    calls.length = 0
  })

  it("loads the project's .env before checking, so config that reads it sees its values", async () => {
    await program.parseAsync(['node', 'protobase', 'doctor', '--without-database'])
    expect(calls).toEqual(['env', 'doctor'])
  })
})

it('preflights the requested doctor config folder before connecting', async () => {
  await program.parseAsync(['node', 'protobase', 'doctor', 'postgres://nobody@127.0.0.1:1/none', '--config', 'alternate'])
  expect(preflight).toHaveBeenCalledWith(process.cwd(), 'tool', [], { configDir: path.resolve('alternate') })
})

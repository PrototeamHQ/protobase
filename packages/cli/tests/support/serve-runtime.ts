import path from 'node:path'
import { root, typescriptArgs } from './auth-project'

const main = path.join(root, 'packages/cli/src/serve/main.ts')

/**
 * The executable the image runs, when PROTOBASE_SERVE_EXECUTABLE names one: CI compiles it once per run with the image's
 * flags (scripts/serve-executable), and the tests of what a deployed app runs start it.
 */
export const serveExecutable = process.env.PROTOBASE_SERVE_EXECUTABLE ? path.resolve(process.env.PROTOBASE_SERVE_EXECUTABLE) : undefined

/** The serve runtime's command line: that executable, or without it the runtime's sources on the test's own runtime. */
export const serveRuntime = (args: string[]) => (serveExecutable ? { file: serveExecutable, args } : { file: process.execPath, args: [...typescriptArgs(main), ...args] })

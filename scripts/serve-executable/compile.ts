import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

// The flags docker/protobase/Dockerfile compiles the runtime with: its bytecode, and no .env or bunfig.toml read from the
// working directory, but package.json files read, as a bundle's node_modules need.
const flags = ['--compile', '--bytecode', '--format=esm', '--target=bun', '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig', '--compile-autoload-package-json']

/** `runtime`, the serve runtime `protobase build-serve --bun` wrote, compiled into the executable the image runs, under Bun. */
export const compileServeRuntime = async (runtime: string, outFile: string) => {
  if (!process.versions.bun) throw new Error('The serve runtime compiles with Bun, as the image builds it')
  await promisify(execFile)(process.execPath, ['build', ...flags, '--outfile', outFile, runtime])
}

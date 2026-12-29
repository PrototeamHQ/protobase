import { Console } from 'node:console'

/** Keep stdout for a command's result, even if the app logs while its config loads. */
export const withLogsOnStderr = async <T>(run: () => Promise<T>): Promise<T> => {
  const { write } = process.stdout
  const console = globalThis.console
  globalThis.console = new Console({ stdout: process.stderr, stderr: process.stderr })
  process.stdout.write = process.stderr.write.bind(process.stderr)
  try {
    return await run()
  } finally {
    process.stdout.write = write
    globalThis.console = console
  }
}

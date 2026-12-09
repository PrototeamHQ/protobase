import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppError } from '../app-error'

/** Whose an error is to fix: the app's, or Protobase's and the host's it runs on (`framework`). */
export type ErrorOrigin = 'app' | 'framework'

/** Whether `file`, an absolute path, holds the app's own code, such as a file of its bundle. */
export type IsAppFile = (file: string) => boolean

// The file of a stack line `at name (location)` or `at location`, the location's line and column cut off; `undefined`
// for a line that is no frame or a frame without a file, such as `native` or `<anonymous>`.
const frameFile = (line: string) => {
  const frame = /^\s+at (?:async )?(?:.*\((.+)\)|(.+))$/.exec(line)
  if (!frame) return
  const location = (frame[1] ?? frame[2]!).replace(/(:\d+)+$/, '')
  const file = location.startsWith('file://') ? fileURLToPath(location) : location
  return path.isAbsolute(file) ? file : undefined
}

/**
 * The file of the frame that threw `stack`: its first frame in a file, past the frames of the runtime itself (such
 * as `node:internal/...`, `native` or `JSON.parse (<anonymous>)`).
 */
export const throwingFile = (stack: string) => {
  for (const line of stack.split('\n')) {
    if (/^\s+at node:|\(node:/.test(line)) continue
    const file = frameFile(line)
    if (file) return file
  }
  return
}

/**
 * Whose `error` is, as error trackers tell the app's frames from the rest: the app's when the frame that threw it is in
 * the app's own code, or when it is an `AppError`, which Protobase throws for what the app must fix; Protobase's and
 * the host's otherwise, a value that is no error or has no frame in a file included.
 */
export const errorOrigin = (error: unknown, isAppFile: IsAppFile): ErrorOrigin => {
  if (error instanceof AppError) return 'app'
  const file = error instanceof Error && error.stack ? throwingFile(error.stack) : undefined
  return file && isAppFile(file) ? 'app' : 'framework'
}

/**
 * The app's files: those under `roots`, its folder by each path it goes by (such as its real path besides a link),
 * except under a `node_modules` there, whose packages are not the app's own code.
 */
export const appFilesUnder = (...roots: string[]): IsAppFile => (file) =>
  roots.some((root) => {
    const relative = path.relative(root, file)
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative) && !relative.split(path.sep).includes('node_modules')
  })

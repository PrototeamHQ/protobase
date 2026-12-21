import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { AppError } from '@protobase/server'
import { envFileKeys, projectEnvFiles } from '../mobile/child-env'

/**
 * The environment variable in which the hosting platform names its own client code for an app it serves: the absolute
 * path of one ES module, which `serve` names in the shell's page and the shell imports (`loadInternalClient` of
 * @protobase/ui). Internal and undocumented: only the server's own environment sets it, never an app.
 */
export const internalClientVariable = 'PROTOBASE_INTERNAL_CLIENT'

/** The module as `serve` serves it: at a path named by its content's hash, so a new module is a new path. */
export type InternalClientModule = { path: string; body: string }

/**
 * The module the server's own environment names, none when it names none. An env file that sets the variable stops
 * the server, the one Bun loaded from `cwd` and the one `serve` loaded (`envFile`) alike, as would a path that is not
 * absolute or is no file: an app's files never choose the platform's code.
 */
export const hostInternalClient = (env: Readonly<Record<string, string | undefined>>, { cwd, envFile }: { cwd: string; envFile?: string }): InternalClientModule | undefined => {
  const named = env[internalClientVariable]
  const files = [...projectEnvFiles(cwd), ...(envFile && existsSync(envFile) ? [envFile] : [])]
  const setBy = files.filter((file) => envFileKeys([file]).has(internalClientVariable))
  if (setBy.length > 0) throw new AppError(`${internalClientVariable} is set in ${setBy.join(', ')}; only the server's own environment may set it`)
  if (named === undefined || named === '') return
  if (!path.isAbsolute(named)) throw new AppError(`${internalClientVariable} takes an absolute path, not ${named}`)
  if (!existsSync(named) || !statSync(named).isFile()) throw new AppError(`${internalClientVariable} names ${named}, which is no file`)
  const body = readFileSync(named, 'utf8')
  return { path: `/-/internal-client.${createHash('sha256').update(body).digest('hex').slice(0, 12)}.js`, body }
}

/** The shell's page naming the module, which the shell imports as it starts. */
export const withInternalClient = (page: string, module: InternalClientModule) => {
  if (!page.includes('</head>')) throw new Error("The shell's page has no </head> to name the platform's client code in")
  return page.replace('</head>', `<meta name="protobase-internal-client" content="${module.path}"></head>`)
}

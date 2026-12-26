import { exec, execFile } from 'node:child_process'
import { win32 } from 'node:path'
import { promisify } from 'node:util'
import { manifestKey, packageSpecifier } from './manifest'

/** Search the inherited installation directories, without executables supplied by the app. */
export const npmShellEnv = (projectDir: string, env: NodeJS.ProcessEnv) => {
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH'
  const directories = (env[pathKey] ?? '').split(';').map((directory) => directory.trim().replace(/^"(.*)"$/, '$1'))
  const trusted = directories.filter((directory) => {
    if (!win32.isAbsolute(directory) || win32.parse(directory).root.length === 1) return false
    const relative = win32.relative(projectDir, directory)
    return relative === '..' || relative.startsWith('..\\') || win32.isAbsolute(relative)
  })
  return {
    ...env,
    [pathKey]: trusted.join(';'),
    // cmd uses PATH alone when this variable is present.
    NoDefaultCurrentDirectoryInExePath: 'true',
  }
}

export const npmView = async (projectDir: string, pkg: string) => {
  if (!packageSpecifier.test(pkg)) throw new Error(`Invalid npm package name: ${pkg}`)
  const args = ['view', pkg, manifestKey, '--json']
  // npm.cmd requires a shell on Windows. The package name is the only variable shell argument.
  return process.platform === 'win32'
    ? promisify(exec)(`npm ${args.join(' ')}`, { cwd: projectDir, env: npmShellEnv(projectDir, process.env) })
    : promisify(execFile)('npm', args, { cwd: projectDir })
}

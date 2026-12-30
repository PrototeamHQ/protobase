import { packageName } from '../build/packages/package-dir'
import { cliPackages } from '../dev/server-package'
import { cliProtobaseIds, provideCliModules } from './cli-modules'
import { importProjectFiles } from './import-project-file'

/**
 * How the project's files load with the CLI's own @protobase packages, as the serve runtime supplies them to the app's
 * bundle, so a project locked to another version, or beside a global CLI, loads no second copy: under Bun as Bun's
 * virtual modules, under Node through Vite's module runner, which resolves them from the CLI with the other packages the
 * runtime supplies.
 */
export const importWithCliPackages = (projectDir: string) => {
  if (process.versions.bun !== undefined) provideCliModules()
  const cli = cliPackages()
  const packages = { ...cli, dedupe: [...new Set([...cli.dedupe, ...cliProtobaseIds().map((id) => packageName(id)!)])] }
  return (files: string[]) => importProjectFiles(files, projectDir, packages, { readOnly: true })
}

import type { ConfigCommand } from '@protobase/config'
import { loadSourceConfig } from '../config/source-config'
import { loadNearestEnvFile } from '../dev/env'
import { importProjectFiles } from '../project/import-project-file'
import type { Extension } from '../project/extensions'

/** Loads module requirements before a command prepares a database or writes generated files. */
export const loadModulesForCommand = (projectDir: string, command: ConfigCommand, extensions: Extension[] = [], { fresh = false, configDir }: { fresh?: boolean; configDir?: string } = {}) => {
  loadNearestEnvFile(projectDir)
  return loadSourceConfig(projectDir, { command, extensions, readOnly: true, configDir, ...(fresh && { importModules: (files) => importProjectFiles(files, projectDir, undefined, { readOnly: true, fresh }) }) })
}

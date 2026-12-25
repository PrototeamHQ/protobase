import type { ConfigCommand } from '@protobase/config'
import { loadSourceConfig } from '../config/source-config'
import { loadNearestEnvFile } from '../dev/env'
import type { Extension } from '../project/extensions'

/** Loads module requirements before a command prepares a database or writes generated files. */
export const loadModulesForCommand = (projectDir: string, command: ConfigCommand, extensions: Extension[] = []) => {
  loadNearestEnvFile(projectDir)
  return loadSourceConfig(projectDir, { command, extensions, readOnly: true })
}

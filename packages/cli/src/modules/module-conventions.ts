import { conventionModuleFiles } from '../config/convention-modules'
import type { ProjectFiles } from '../config/project-files'

// The conventions that add contents of a module to the app. A frame's named declaration is discovered in its source.
const contributionPaths = [
  'config/index.ts',
  'config/roles.ts',
  'assistant/tools.ts',
  'mcp/tools.ts',
  /^config\/[^/]+\/ui\.ts$/,
  /^functions\/(?:[^/]+\.ts|[^/]+\/index\.ts)$/,
  /^(?:jobs|derived|hooks|workflows\/plugins)\/[^/]+\.ts$/,
  /^locales\/[^/]+\/[^/]+\.json$/,
  /^migrations\/[^/]+\.sql$/,
]

const fixedConventions = new Set<string>(conventionModuleFiles)

/** Fixed conventions need their own entry even inside a folder of named contributions. */
export const appConventionFiles = (files: string[]) => files.filter((file) =>
  !contributionPaths.some((allowed) => typeof allowed === 'string' ? allowed === file : !fixedConventions.has(file) && allowed.test(file)),
)

export const appConventionError = (label: string, moves: string[]) =>
  new Error(`The ${label} declares app-wide configuration: ${moves.join(' and ')}.`)

/** Enforce the same policy for files looked up after composition, including newly added conventions. */
export const moduleConventionFiles = (files: ProjectFiles, label: string): ProjectFiles => {
  const check = (found: string[]) => {
    const refused = appConventionFiles(found)
    if (refused.length) throw appConventionError(label, [`put ${refused.join(', ')} in the app`])
  }
  return {
    ...files,
    module: (file) => {
      const load = files.module(file)
      if (load) check([file])
      return load
    },
    folder: (folder) => {
      const found = files.folder(folder)
      check(found)
      return found
    },
  }
}

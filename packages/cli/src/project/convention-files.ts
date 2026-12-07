import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

/** The folders of a config folder that hold a ui.ts, whose views the convention adds to config/index.ts's, in name order. */
export const uiDirs = (configDir: string) =>
  readdirSync(configDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(configDir, entry.name, 'ui.ts')))
    .map((entry) => entry.name)
    .sort()

/**
 * The app's texts by convention, `locales/<lng>/<ns>.json` in `projectDir`, as language, namespace and file, in name
 * order. A file whose name is not a namespace's, such as `notes.md`, is not one of them.
 */
export const localeFiles = (projectDir: string) => {
  const dir = path.join(projectDir, 'locales')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .flatMap((language) =>
      readdirSync(path.join(dir, language))
        .filter((name) => /^[A-Za-z0-9_-]+\.json$/.test(name))
        .sort()
        .map((name) => ({ language, namespace: name.slice(0, -'.json'.length), file: path.join(dir, language, name) })),
    )
}

import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { isAfterFile } from '../record/after-file'
import { statesModel, textBeforeRecord } from '../record/record-block'
import { parseHeader, type Header } from './header'

/** A numbered migration of the project's folder; `header` when Protobase wrote it. */
export type MigrationFile = { file: string; number: number; text: string; header?: Header }

const numbered = /^(\d+)_.*\.sql$/

/** The numbered migrations of `dir`, by number then name, their `.after.sql` aside; none when it does not exist. */
export const readMigrationFiles = async (dir: string): Promise<MigrationFile[]> => {
  if (!existsSync(dir)) return []
  const names = (await readdir(dir)).filter((file) => numbered.test(file) && !isAfterFile(file)).sort()
  const files = await Promise.all(
    names.map(async (file) => {
      const text = await readFile(path.join(dir, file), 'utf8')
      const header = parseHeader(text)
      return { file, number: Number(numbered.exec(file)![1]), text, ...(header && { header }) }
    }),
  )
  return files.sort((a, b) => a.number - b.number || a.file.localeCompare(b.file))
}

/** Whether the record block of a file's `text` states the framework's model (`statesModel`), whatever the text before it holds. */
export const recordStatesModel = (text: string) => statesModel(text.slice(textBeforeRecord(text).length))

/** The files whose record block states the framework's model, in order. */
export const modelFiles = (files: MigrationFile[]) => files.filter((file): file is MigrationFile & { header: Header } => file.header !== undefined && recordStatesModel(file.text))

/**
 * The files of each number two or more files stating the framework's model share, such as one from each of two merged
 * branches. Any other files that share a number, such as the app's own beside one Protobase wrote, apply in name order.
 */
export const sharedNumbers = (files: MigrationFile[]) =>
  [...new Set(files.map(({ number }) => number))]
    .map((number) => files.filter((file) => file.number === number))
    .filter((same) => modelFiles(same).length > 1)

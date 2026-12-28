import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** The folder in a project where Protobase keeps what it generates, such as the mobile workspace; never the app's own files. */
export const protobaseFolder = '.protobase'

/** Create the local state folder and make it ignore its contents in Git. */
export const ensureProtobaseFolder = async (projectDir: string) => {
  const folder = path.join(projectDir, protobaseFolder)
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, '.gitignore'), '*\n', { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error
  })
  return folder
}

import { execFile } from 'node:child_process'
import { rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { promisify } from 'node:util'
import { copyDeclarations } from './copy-declarations'
import { writeLicenses } from './licenses'

const typescriptDir = path.dirname(createRequire(import.meta.url).resolve('typescript/package.json'))

// An app skips the check of declarations, so what one of them imports and cannot find is `any` there without a word.
// The compiler reads all of them here, and may read nothing but the package and its own library.
const check = async (dist: string) => {
  const project = path.join(dist, 'check.json')
  await writeFile(project, JSON.stringify({ extends: '../tsconfig.json', compilerOptions: { skipLibCheck: false }, include: ['**/*.d.ts'], exclude: [] }))
  const run = promisify(execFile)(process.execPath, [path.join(typescriptDir, 'bin/tsc'), '-p', project, '--listFiles', '--pretty', 'false'], { maxBuffer: 64 * 1024 * 1024 })
  const { stdout } = await run.catch((error: { code?: unknown; stdout: string }) => {
    if (typeof error.code !== 'number') throw error
    return error
  })
  await rm(project)
  const lines = stdout.trim().split('\n')
  const errors = lines.filter((line) => line.includes('error TS'))
  if (errors.length > 0) throw new Error(`The declarations do not compile:\n${errors.join('\n')}`)
  const outside = lines.filter((file) => !file.startsWith(`${dist}/`) && !/\/lib\/lib\.[^/]*d\.ts$/.test(file))
  if (outside.length > 0) throw new Error(`The declarations read files the package does not hold:\n${outside.join('\n')}`)
}

/** Completes the bundle in `dist`: the copied declarations, the licences, and the check of all of it. */
export const finish = async (dist: string) => {
  await writeLicenses(dist, await copyDeclarations(dist))
  await check(dist)
}

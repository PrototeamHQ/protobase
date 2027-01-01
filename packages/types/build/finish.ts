import { execFile } from 'node:child_process'
import { rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { promisify } from 'node:util'
import { writeLicenses } from '../../../scripts/bundled-licenses'
import { copyDeclarations } from './copy-declarations'
import { dropUnreached } from './drop-unreached'

const typescript = createRequire(import.meta.url).resolve('typescript/package.json')
// TypeScript 7 keeps its library beside the compiler, in the package of the platform.
const libraryDir = path.join(path.dirname(createRequire(typescript).resolve(`@typescript/typescript-${process.platform}-${process.arch}/package.json`)), 'lib')

// An app skips the check of declarations, so what one of them imports and cannot find is `any` there without a word.
// The compiler reads all of them here, and may read nothing but the package and its own library.
const check = async (dist: string) => {
  const project = path.join(dist, 'check.json')
  await writeFile(project, JSON.stringify({ extends: '../tsconfig.json', compilerOptions: { skipLibCheck: false }, include: ['**/*.d.ts'], exclude: [] }))
  const run = promisify(execFile)(process.execPath, [path.join(path.dirname(typescript), 'bin/tsc'), '-p', project, '--listFiles', '--pretty', 'false'], { maxBuffer: 64 * 1024 * 1024 })
  const { stdout } = await run.catch((error: { code?: unknown; stdout: string }) => {
    if (typeof error.code !== 'number') throw error
    return error
  })
  await rm(project)
  const lines = stdout.trim().split('\n')
  const errors = lines.filter((line) => line.includes('error TS'))
  if (errors.length > 0) throw new Error(`The declarations do not compile:\n${errors.join('\n')}`)
  const outside = lines.filter((file) => !file.startsWith(`${dist}/`) && path.dirname(file) !== libraryDir)
  if (outside.length > 0) throw new Error(`The declarations read files the package does not hold:\n${outside.join('\n')}`)
}

/** Makes `dist` from the `bundle` in it: what the entries reach, the copied declarations, the licences, and the check of all of it. */
export const finish = async (bundle: string) => {
  const dist = path.dirname(bundle)
  await dropUnreached(bundle, dist)
  await rm(bundle, { recursive: true })
  await writeLicenses(dist, 'The declarations in this folder include those of the packages below.', await copyDeclarations(dist))
  await check(dist)
}

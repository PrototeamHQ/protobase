import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { presetPath } from './preset-files'
import { caretRange, presetPackage, presetTsconfig } from './preset-package'
import type { Preset } from './presets'

const root = path.join(import.meta.dirname, '..', '..', '..')

// The example's files as git sees them: tracked or new, never ignored ones such as node_modules, dist or .env.
const exampleFiles = (sourceDir: string) =>
  execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: sourceDir, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)

const writePackage = (sourceDir: string, range: string, outDir: string) => {
  const source = JSON.parse(readFileSync(path.join(sourceDir, 'package.json'), 'utf8'))
  writeFileSync(path.join(outDir, 'package.json'), `${JSON.stringify(presetPackage(source, range), null, 2)}\n`)
}

const lock = (outDir: string, env?: NodeJS.ProcessEnv) =>
  execFileSync('bun', ['install', '--lockfile-only'], { cwd: outDir, env, stdio: 'inherit' })

const writeTsconfig = (sourceDir: string, outDir: string) => {
  const source = JSON.parse(readFileSync(path.join(sourceDir, 'tsconfig.json'), 'utf8'))
  writeFileSync(path.join(outDir, 'tsconfig.json'), `${JSON.stringify(presetTsconfig(source), null, 2)}\n`)
}

/**
 * Writes one preset's files to `outDir`, without a lockfile: a standalone copy of its example with the @protobase
 * packages in `range`, bundled, and a tsconfig.json that extends what `protobase types` writes.
 */
export const writePresetFiles = (preset: Preset, range: string, outDir: string) => {
  const sourceDir = path.join(root, preset.source)
  rmSync(outDir, { recursive: true, force: true })
  for (const file of exampleFiles(sourceDir)) {
    const target = presetPath(file)
    if (!target) continue
    mkdirSync(path.dirname(path.join(outDir, target)), { recursive: true })
    copyFileSync(path.join(sourceDir, file), path.join(outDir, target))
  }
  writePackage(sourceDir, range, outDir)
  writeTsconfig(sourceDir, outDir)
}

/**
 * Writes one preset's files as an app made outside the Protobase images has them: with sharp, in the range
 * @protobase/server takes, in the dependencies of one that uses it. In the images it is in /node_modules.
 */
export const writeStandalonePreset = (preset: Preset, range: string, outDir: string) => {
  writePresetFiles(preset, range, outDir)
  if (!('usesSharp' in preset)) return
  const { peerDependencies } = JSON.parse(readFileSync(path.join(root, 'packages/server/package.json'), 'utf8'))
  const file = path.join(outDir, 'package.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  const dependencies = Object.fromEntries(Object.entries({ ...manifest.dependencies, sharp: peerDependencies.sharp }).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(file, `${JSON.stringify({ ...manifest, dependencies }, null, 2)}\n`)
}

/**
 * Writes one preset to `outDir`: its files in `version`'s caret range (see caretRange), so the app takes the updates
 * semver calls compatible, and its own bun.lock, which bun resolves from the registry at exactly `version`, so those
 * packages must be published at that version (or served by `options.registry` for packed local tarballs).
 */
export const writePreset = (preset: Preset, version: string, outDir: string, options?: { registry?: string; env?: NodeJS.ProcessEnv }) => {
  // Locked at exactly `version` first; bun keeps that locked version when the range then widens around it.
  writePresetFiles(preset, version, outDir)
  if (options?.registry) writeFileSync(path.join(outDir, '.npmrc'), `@protobase:registry=${options.registry}\n`)
  lock(outDir, options?.env)
  writePackage(path.join(root, preset.source), caretRange(version), outDir)
  lock(outDir, options?.env)
}

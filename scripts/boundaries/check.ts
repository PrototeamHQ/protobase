// Holds the repository to its dependency rules (.dependency-cruiser.cjs) and keeps static imports free of cycles
// (.dependency-cruiser-cycles.cjs). It also fails a cruise that read far fewer modules than the repository has, or that
// dependency-cruiser warns about its environment for, such as finding no TypeScript compiler it supports: without one
// it misses the TypeScript sources and passes having checked almost nothing. It holds the aliases of each package's
// `imports` to its dependencies itself, as dependency-cruiser cannot (import-aliases.ts).
//
//   bun scripts/boundaries/check.ts
import { spawnSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { format, type ICruiseResult } from 'dependency-cruiser'
import { undeclaredAliases } from './import-aliases'

const roots = ['packages', 'test-support', 'tests', 'docs-examples', '.storybook']
const configs = ['.dependency-cruiser.cjs', '.dependency-cruiser-cycles.cjs']
// A full cruise reads about 6,700 modules.
const minimumModules = 5000
const depcruise = path.join(import.meta.dirname, '../node_modules/.bin/depcruise')

let failed = false
for (const file of globSync('packages/*/package.json')) {
  const aliases = undeclaredAliases(JSON.parse(readFileSync(file, 'utf8')))
  if (aliases.length === 0) continue
  console.error(`${file}: imports name packages its dependencies do not list: ${aliases.join(', ')}`)
  failed = true
}
for (const config of configs) {
  const cruise = spawnSync(depcruise, [...roots, '--config', config, '--output-type', 'json'], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: Infinity })
  if (cruise.status !== 0) throw new Error(`depcruise --config ${config} exited with ${cruise.status}`)
  const result: ICruiseResult = JSON.parse(cruise.stdout)
  const report = await format(result, { outputType: 'err' })
  process.stdout.write(report.output as string)
  if (report.exitCode !== 0) failed = true

  // depcruise has printed each environment issue's description.
  const { totalCruised, environment } = result.summary
  const issues = environment.issues ?? []
  for (const issue of issues) console.error(`${config}: ${issue.name}`)
  if (totalCruised < minimumModules) console.error(`${config}: cruised ${totalCruised} modules, expected at least ${minimumModules}`)
  if (issues.length > 0 || totalCruised < minimumModules) failed = true
}
if (failed) process.exit(1)

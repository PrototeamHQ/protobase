import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildWorkbook } from '../../packages/ui/src/app/testing/xlsx-fixture'

const root = path.resolve(__dirname, '../..')

// A package's modules built by its own tsdown config into a folder of the test's, the types and stylesheets left out. Bun runs it
// whatever runs the tests: it loads a config's extensionless imports, which Node does not.
const builder = `
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const [packageDir, outDir] = process.argv.slice(2)
const { build } = await import(pathToFileURL(createRequire(packageDir + '/package.json').resolve('tsdown')).href)
await build({ cwd: packageDir, outDir, dts: false, copy: [], logLevel: 'warn' })
`

const reader = `
import { cellText, isSheetDate, isSheetJson, loadTexts, sheetNames, sheetRows } from '@protobase/ui/internal/sheets'
import { readFile } from 'node:fs/promises'
const rows = async (file, sheet) => {
  const read = []
  for await (const { line, cells } of sheetRows(file, sheet)) read.push([line, ...cells.map(cellText)])
  return read
}
await loadTexts('en')
const csv = new File(['Name;Qty\\nBolt;3\\n'], 'parts.csv')
const workbook = new File([await readFile(process.argv[2])], 'parts.xlsx')
const refused = await rows(new File([new Uint8Array([0x4e, 0xff, 0xfe])], 'other.csv')).catch((error) => error.message)
console.log(JSON.stringify({
  dom: typeof document,
  csv: await rows(csv),
  sheets: await sheetNames(workbook),
  workbook: await rows(workbook, 'Parts'),
  kinds: [isSheetDate({ date: '2026-03-01' }), isSheetJson({ json: [] }), isSheetDate('2026-03-01')],
  refused,
}))
`

describe('the built @protobase/ui/internal/sheets', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await realpath(await mkdtemp(path.join(tmpdir(), 'protobase-sheets-')))
    await writeFile(path.join(dir, 'build.mjs'), builder)
    await writeFile(path.join(dir, 'read.mjs'), reader)
    await writeFile(path.join(dir, 'parts.xlsx'), Buffer.from(await (await buildWorkbook({ Notes: [['Empty']], Parts: [['Name', 'Qty', 'Since'], ['Bolt', 3, { serial: 46082 }]] })).arrayBuffer()))
    // The packages as npm installs them, with only what the reader depends on beside them: React is not there to load
    for (const name of ['schema', 'ui']) {
      const source = path.join(root, 'packages', name)
      const installed = path.join(dir, 'node_modules/@protobase', name)
      await mkdir(installed, { recursive: true })
      const { publishConfig, ...manifest } = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'))
      await writeFile(path.join(installed, 'package.json'), JSON.stringify({ ...manifest, ...publishConfig }))
      const built = spawnSync('bun', [path.join(dir, 'build.mjs'), source, path.join(installed, 'dist')], { encoding: 'utf8' })
      if (built.status !== 0) throw new Error(built.stderr)
    }
    for (const [name, from] of [['fflate', 'ui'], ['intl-messageformat', 'ui'], ['papaparse', 'ui'], ['aip-parsers', 'schema'], ['eventsource-parser', 'schema'], ['kysely', 'schema'], ['semver', 'schema'], ['zod', 'schema']] as const) {
      await symlink(await realpath(path.join(root, 'packages', from, 'node_modules', name)), path.join(dir, 'node_modules', name))
    }
  }, 60_000)
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it.each(['bun', 'node'])('reads a CSV and a workbook in a plain %s process, without React', (runtime) => {
    const run = spawnSync(runtime, [path.join(dir, 'read.mjs'), path.join(dir, 'parts.xlsx')], { cwd: dir, encoding: 'utf8' })
    expect(run.stderr).toBe('')
    expect(JSON.parse(run.stdout)).toEqual({
      dom: 'undefined',
      csv: [[1, 'Name', 'Qty'], [2, 'Bolt', '3']],
      sheets: ['Notes', 'Parts'],
      workbook: [[1, 'Name', 'Qty', 'Since'], [2, 'Bolt', '3', '2026-03-01']],
      kinds: [true, true, false],
      refused: expect.stringContaining('UTF-8'),
    })
  })
})

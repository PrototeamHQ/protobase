import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const entry = (file: string) => JSON.stringify(fileURLToPath(new URL(`../${file}`, import.meta.url)))

// The modules of React PDF's renderer a fresh Bun process has loaded once it imported every entry of the package,
// defined a document and ran `then`, from its module registry.
const rendererLoadedBy = (then: string) => {
  const script = [
    `const { createElement: h } = await import('react')`,
    `await import(${entry('index.ts')})`,
    `await import(${entry('server.ts')})`,
    `const { definePdf, Document, Page } = await import(${entry('pdf.ts')})`,
    `const empty = definePdf({ name: 'empty', component: () => h(Document, null, h(Page)) })`,
    then,
    `console.log(JSON.stringify(Object.keys(require.cache)))`,
  ].join('\n')
  const run = spawnSync('bun', ['-e', script], { encoding: 'utf8' })
  expect(run.stderr).toBe('')
  return (JSON.parse(run.stdout) as string[]).filter((file) => /@react-pdf\/renderer|pdfkit/.test(file))
}

describe("React PDF's renderer", () => {
  // Two cold Bun processes that each import the package and the server it runs on: a second alone, and past the default 5 seconds on a busy CI runner.
  it('is loaded on the first document rendered, not by an entry of the package or a definition', () => {
    expect(rendererLoadedBy('')).toEqual([])
    expect(rendererLoadedBy('await empty.render({})')).not.toEqual([])
  }, 30_000)
})

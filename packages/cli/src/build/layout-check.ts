import type { Plugin } from 'vite'

// Layout files are data: their JSX becomes JSON for the browser. The JSX runtime refuses a function prop when the
// config loads; this check refuses what is visibly not static at build time already, with the file and line, before
// any project code runs. Two kinds of arrow are data too, run once as the config loads: a filter's or a condition's,
// `(f) => f.done.eq(false)`, which writes its AIP-160 text, and a record block's child or a graph's `node`,
// `(run) => <Text>{run.outcome}</Text>`, which writes its placeholders; each is one expression, never a body of statements.

const pragma = /@jsxImportSource\s+@protobase\/layout\b/

export const isLayoutSource = (code: string) => pragma.test(code)

/** Fails the config bundle on the first layout file with problems, listing all of them. */
export const layoutCheck = (): Plugin => ({
  name: 'protobase-layout-check',
  enforce: 'pre',
  async transform(code, id) {
    if (!/\.[jt]sx$/.test(id) || id.includes('/node_modules/') || !isLayoutSource(code)) return undefined
    const { layoutProblems } = await import('./layout-problems')
    const problems = layoutProblems(code, id)
    if (problems.length > 0) this.error(`Layout ${id} is not static:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
    return undefined
  },
})

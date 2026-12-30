import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const files = {
  'config/index.ts': "export { home } from './home/page'\n",
  'config/home/page.tsx': `/** @jsxImportSource @protobase/layout */
import { frame, Page, page, Text } from '@protobase/layout'

const Clock = frame('Clock', { bundle: './clock.ts', fallback: [] })

export const home = page('home', <Page title="Home"><Text>Now</Text><Clock /></Page>)
`,
  'config/home/clock.ts': "document.body.textContent = new Date().toISOString()\n",
}

/** Builds an app with a layout and a frame on the packages installed in `installed`, and checks the build loads no TypeScript compiler. */
export const checkLayoutBuild = async (installed, run) => {
  const app = path.join(installed, 'layout-app')
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(app, file)), { recursive: true })
    writeFileSync(path.join(app, file), content)
  }
  await run(installed, 'bun', '-e', `
    import assert from 'node:assert/strict'
    import { readdirSync } from 'node:fs'
    import { runCommand } from '@protobase/cli/runner'
    const result = await runCommand(['build'], { cwd: 'layout-app' })
    assert.equal(result.exitCode, 0, result.stderr + result.stdout)
    assert.equal(readdirSync('layout-app/dist/public/frames').length, 1)
    assert.deepEqual(Object.keys(require.cache).filter(file => /\\/node_modules\\/(?:ts-morph|@ts-morph|typescript)\\//.test(file)), [])
  `)
  rmSync(app, { recursive: true })
}

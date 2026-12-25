import { expect, it } from 'vitest'
import { configEditor } from './config-editor'

it('adds a constructor to a literal selection and preserves surrounding comments and settings', () => {
  const editor = configEditor('/project/protobase.config.ts', `import { defineConfig } from '@protobase/config'

// Preserve sign-in on this project.
export default defineConfig({ auth: false, modules: [] })
`)
  const alias = editor.freshAlias('records')
  editor.array!.addElement(`${alias}({ mode: "compact" })`)
  editor.insertImport({ specifier: '@example/tools', exported: 'records', alias })
  expect(editor.source.getFullText()).toContain('import { records as pb_records } from "@example/tools"')
  expect(editor.source.getFullText()).toContain('// Preserve sign-in on this project.')
  expect(editor.source.getFullText()).toContain('auth: false, modules: [pb_records({ mode: "compact" })]')
})

it.each([
  'defineConfig(() => ({ modules: [] }))',
  'defineConfig({ modules: [...otherModules] })',
  'defineConfig({ ...otherConfig, modules: [] })',
  'defineConfig({ modules: makeModules() })',
])('leaves %s for the app author', (expression) => {
  const text = `export default ${expression}\n`
  const editor = configEditor('/project/protobase.config.ts', text)
  expect(editor.config).toBeUndefined()
  expect(editor.source.getFullText()).toBe(text)
})

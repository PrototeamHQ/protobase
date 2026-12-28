import { expect, it } from 'vitest'
import { SyntaxKind } from 'ts-morph'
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

it('keeps a default constructor import that another expression still uses', () => {
  const editor = configEditor('/project/protobase.config.ts', `import records from '@example/tools'
export const available = records.manifest
export default defineConfig({ modules: [records()] })
`)
  const cleanup = editor.forgetImport(editor.array!.getElements()[0]!.asKindOrThrow(SyntaxKind.CallExpression))
  editor.array!.removeElement(0)
  cleanup?.()
  expect(editor.source.getFullText()).toContain("import records from '@example/tools'")
})

it('preserves a namespace import when removing an unused default binding', () => {
  const editor = configEditor('/project/protobase.config.ts', `import records, * as tools from '@example/tools'
export default defineConfig({ url: tools.url, modules: [records()] })
`)
  const cleanup = editor.forgetImport(editor.array!.getElements()[0]!.asKindOrThrow(SyntaxKind.CallExpression))
  editor.array!.removeElement(0)
  cleanup?.()
  expect(editor.source.getFullText()).toBe(`import * as tools from '@example/tools'
export default defineConfig({ url: tools.url, modules: [] })
`)
})

it('drops an import when all its uses were in the removed call', () => {
  const editor = configEditor('/project/protobase.config.ts', `import records from '@example/tools'
export default defineConfig({ modules: [records(records.defaults)] })
`)
  const cleanup = editor.forgetImport(editor.array!.getElements()[0]!.asKindOrThrow(SyntaxKind.CallExpression))
  editor.array!.removeElement(0)
  cleanup?.()
  expect(editor.source.getFullText()).toBe('export default defineConfig({ modules: [] })\n')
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

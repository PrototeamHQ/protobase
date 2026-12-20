import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import { FileInput } from './create-page'
import { Select, Input } from './form-inputs'
import type { LayoutNode } from './node'
import { Form } from './page-form'
import { nested as models } from './testing/models'

const functions = new Set(['create-app', 'preview-sheet', 'app-spreadsheet'])
const problems = (tree: LayoutNode) => pageProblems({ name: 'new-app', title: 'New app', tree }, { models, actions: () => new Set(), functions })
const sheet = (file: Partial<Parameters<typeof FileInput>[0]> = {}) =>
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create',
      call: 'create-app',
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        FileInput({
          name: 'preview',
          function: 'preview-sheet',
          label: 'Spreadsheet',
          query: { sheet: '{{@form.sheet}}' },
          send: { function: 'app-spreadsheet', path: '/{{@data.answer.id}}', query: { sheet: '{{@form.sheet}}' } },
          children: Select({ name: 'sheet', label: 'Sheet', choices: '{{sheets}}' }),
          ...file,
        }),
      ],
    }),
  })

describe('a file a page form keeps', () => {
  it("refuses a query slot that names no input of the form", () => {
    expect(problems(sheet({ query: { sheet: '{{@form.tab}}' } }))[0]).toMatch(/<FileInput name="preview">: query: .*tab/)
  })

  it('takes a kept file only in a page form', () => {
    expect(structureProblems(sheet())).toEqual([])
    expect(structureProblems(Page({ title: 'New app', children: FileInput({ name: 'preview', function: 'preview-sheet', label: 'Spreadsheet' }) })).join('\n')).toMatch(/<FileInput> sits only in a create page/)
  })

  it('is read again with the sheet picked under it and sent after the call, its slots reading the answer', () => {
    expect(problems(sheet())).toEqual([])
  })

  it('refuses a function the app has not', () => {
    expect(problems(sheet({ send: { function: 'app-sheets' } }))).toContain('<Page> › <Form> › <FileInput name="preview">: send: no function "app-sheets"; add functions/app-sheets.ts')
  })
})

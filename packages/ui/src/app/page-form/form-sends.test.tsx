// @vitest-environment jsdom
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError, type InvokeOptions } from '@protobase/client'
import { Checklist, ChoiceButton, FileInput, Form, FunctionData, Input, page, Page, Segmented, Select, Text, type LayoutChildren } from '@protobase/layout'
import { button, mountApp, press, settle, shown, texts, type, upload } from '../testing/app-harness'

const newApp = (children: LayoutChildren, props: { go?: string; keepAnswers?: boolean } = {}) => [page('new-app', Page({ title: 'New app', children: Form({ submit: 'Create', call: 'create-app', answer: 'made', ...props, children }) })).toModel()]

beforeEach(() => {
  document.body.innerHTML = ''
})

describe("a page form's answers from the page's address", () => {
  const plans = [{ id: 1, name: 'Free' }, { id: 2, name: 'Pro' }]
  const inputs = [
    Select({ name: 'asked', label: 'Asked', choices: { function: 'plans' } }),
    Checklist({ name: 'racks', label: 'Racks', choices: { function: 'plans' } }),
    FunctionData({ name: 'read', function: 'plans', children: [Select({ name: 'slot', label: 'Slot', choices: '{{@data.read}}' }), Segmented({ name: 'side', label: 'Side', choices: '{{@data.read}}' })] }),
    Select({ name: 'texts', label: 'Texts', choices: [{ id: '2', name: 'Two' }] }),
  ]

  it("are sent as the choices' own ids once a function or a slot answered them, and a text id as text", async () => {
    const sent: unknown[] = []
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'create-app') sent.push(options?.body)
      return name === 'plans' ? plans : {}
    }
    const app = await mountApp('/new-app?asked=2&racks=1,2&slot=2&side=1&texts=2', { pages: newApp(inputs, { keepAnswers: true }) }, invoke)
    await shown(() => texts().includes('Pro'))
    await settle()
    await press('Create')
    expect(sent).toEqual([{ asked: 2, racks: [1, 2], slot: 2, side: 1, texts: '2' }])
    await app.unmount()
  })

  it('hold the button until the first choices are read, so none is sent as text, and hold no form without one', async () => {
    const sent: unknown[] = []
    let answer = (_: unknown) => {}
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'create-app') sent.push(options?.body)
      return name === 'plans' ? new Promise((resolve) => (answer = resolve)) : {}
    }
    const asked = await mountApp('/new-app?asked=2', { pages: newApp([inputs[0]!], { keepAnswers: true }) }, invoke)
    await press('Create')
    expect(sent).toEqual([])
    expect(button('Create')?.disabled).toBe(true)
    await act(async () => answer(plans))
    await settle()
    await press('Create')
    expect(sent).toEqual([{ asked: 2 }])
    await asked.unmount()
    document.body.innerHTML = ''
    const empty = await mountApp('/new-app', { pages: newApp([inputs[0]!], { keepAnswers: true }) }, invoke)
    await press('Create')
    expect(sent).toEqual([{ asked: 2 }, {}])
    await empty.unmount()
  })

  it('stay as they are for a value that is none of the choices', async () => {
    const sent: unknown[] = []
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'create-app') sent.push(options?.body)
      return name === 'plans' ? plans : {}
    }
    const app = await mountApp('/new-app?asked=9', { pages: newApp([inputs[0]!], { keepAnswers: true }) }, invoke)
    await shown(() => texts().includes('Pro'))
    await press('Create')
    expect(sent).toEqual([{ asked: '9' }])
    await app.unmount()
  })
})

describe('a page form whose go leads to no place it may go', () => {
  it('says so and takes another press', async () => {
    const called: string[] = []
    const app = await mountApp('/new-app', { pages: newApp([Input({ name: 'name', label: 'Name' })], { go: '{{@data.made.url}}' }) }, async (name) => {
      called.push(name)
      return { url: 'javascript:alert(1)' }
    })
    await type('Name', 'Shop')
    await press('Create')
    expect(texts()).toContain('It would go to a place that is no https:')
    expect(button('Create')?.disabled).toBe(false)
    await press('Create')
    expect(called).toEqual(['create-app', 'create-app'])
    await app.unmount()
  })
})

describe('a page form held by the refusal of its file', () => {
  const inputs = [FileInput({ name: 'preview', function: 'preview-sheet', label: 'Spreadsheet', send: { function: 'app-spreadsheet' }, children: Text({ children: 'Read' }) }), ChoiceButton({ name: 'plan', value: 'pro', label: 'Create on Pro' })]
  const sheet = (name: string) => new File(['a,b'], name, { type: 'text/csv' })

  it('sends nothing on a ChoiceButton either, until a file is read', async () => {
    const called: string[] = []
    const app = await mountApp('/new-app', { pages: newApp(inputs) }, async (name, options) => {
      called.push(name)
      if (name === 'preview-sheet' && (options?.raw as File).name === 'empty.csv') throw new ApiError({ type: 'urn:protobase:problem:refused', title: 'Refused', status: 422, detail: 'Could not read the file' })
      return {}
    })
    await upload('Spreadsheet', sheet('empty.csv'))
    await press('Create on Pro')
    expect(called).toEqual(['preview-sheet'])
    await upload('Spreadsheet', sheet('stock.csv'))
    await press('Create on Pro')
    expect(called).toEqual(['preview-sheet', 'preview-sheet', 'create-app', 'app-spreadsheet'])
    await app.unmount()
  })
})

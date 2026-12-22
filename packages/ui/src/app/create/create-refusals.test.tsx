// @vitest-environment jsdom
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { NetworkError } from '@protobase/client'
import { CreateCount, CreatePage, FieldInput, Step, Steps } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { mountApp, settle, shown, texts, type } from '../testing/app-harness'

const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), note: f.text().optional() })
  .primaryKey((r) => r.id)

const stepped = (validate?: string) =>
  view<typeof machines>('machines').createPage(
    CreatePage({
      ...(validate && { validate }),
      children: Steps({
        children: [
          Step({ name: 'machine', label: 'The machine', children: [FieldInput({ source: 'name' }), CreateCount({ name: 'count', label: 'How many', max: 5, numbered: ['name'] })] }),
          Step({ name: 'notes', label: 'Notes', children: FieldInput({ source: 'note' }) }),
        ],
      }),
    }),
  )

const input = (validate?: string) => ({ resources: [machines.toModel()], views: [stepped(validate).toModel()], rows: { machines: [] } })

const step = () => document.querySelector('[aria-current="step"]')?.textContent
const next = async () => {
  const link = await shown(() => [...document.querySelectorAll('a')].find((each) => each.textContent?.trim() === 'Next'))
  await act(async () => void link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
  await settle()
}
const create = async () => {
  await act(async () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
  await settle()
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('a count out of range in a create form in steps', () => {
  it('moves to its step at every press, and marks it no more once it is put right', async () => {
    const app = await mountApp('/machines/new', input())
    await type('Name', 'web')
    await type('How many', '9')
    for (const _ of ['first', 'second']) {
      await next()
      expect(step()).toContain('Notes')
      await create()
      expect(step()).toContain('The machine')
    }
    expect(document.querySelector('nav .bg-danger')).not.toBeNull()
    await type('How many', '3')
    expect(document.querySelector('nav .bg-danger')).toBeNull()
    await app.unmount()
  })
})

describe('a refused field of a create form in steps', () => {
  it('keeps the person on its step while they put it right, though a later step still holds one', async () => {
    const three = view<typeof machines>('machines').createPage(
      CreatePage({
        children: Steps({
          children: [
            Step({ name: 'machine', label: 'The machine', children: FieldInput({ source: 'name', required: true }) }),
            Step({ name: 'notes', label: 'Notes', children: FieldInput({ source: 'note' }) }),
            Step({ name: 'many', label: 'How many', children: CreateCount({ name: 'count', label: 'Copies', max: 5, numbered: ['name'] }) }),
          ],
        }),
      }),
    )
    const app = await mountApp('/machines/new', { ...input(), views: [three.toModel()] })
    await type('Copies', '9')
    await next()
    await create()
    expect(step()).toContain('The machine')
    await type('Name', 'w')
    expect(step()).toContain('The machine')
    // The next press moves on to what is left
    await create()
    expect(step()).toContain('How many')
    await app.unmount()
  })
})

describe('a create that gets no answer', () => {
  const lost = () => Promise.reject(new NetworkError())

  it('says it may have saved when the create itself got none, and that nothing was when its check got none', async () => {
    const writes = await mountApp('/machines/new', input(), undefined, () => ({ create: lost }))
    await type('Name', 'web')
    await create()
    expect(texts()).toContain('it may or may not have saved')
    await writes.unmount()
    document.body.innerHTML = ''
    const checks = await mountApp('/machines/new', input('check_machine'), lost)
    await type('Name', 'web')
    await create()
    expect(texts()).toContain('so nothing was saved')
    await checks.unmount()
  })
})

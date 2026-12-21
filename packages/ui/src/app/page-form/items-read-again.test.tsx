// @vitest-environment jsdom
import { act } from 'react'
import { focusManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeOptions } from '@protobase/client'
import { Form, Input, ItemsInput, page, Page } from '@protobase/layout'
import { button, input, mountApp, press, settle, shown, type } from '../testing/app-harness'

type Vm = { id: string; source_name: string; power: string }

const pages = (itemKey?: string) => [
  page(
    'import-vms',
    Page({
      title: 'Import VMs',
      children: Form({
        submit: 'Import',
        call: 'import',
        children: ItemsInput({ name: 'vms', label: 'VMs', items: { function: 'host_vms' }, ...(itemKey && { itemKey }), heading: '{{source_name}}', tick: 'Import it', children: Input({ name: 'name', label: 'Name' }) }),
      }),
    }),
  ).toModel(),
]

// The page looked at again once what it read is stale
const lookAgain = async () => {
  vi.setSystemTime(Date.now() + 60_000)
  await act(async () => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
  await settle()
}

const tick = async (at: number) => {
  const yes = [...document.querySelectorAll('button')].filter((each) => each.textContent?.trim() === 'Yes')[at]!
  await act(async () => yes.click())
  await settle(2)
}

describe('an ItemsInput whose list is read again', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.useFakeTimers({ toFake: ['Date'] })
  })
  afterEach(() => {
    focusManager.setFocused(undefined)
    vi.useRealTimers()
  })

  const web = { id: 'a-1', source_name: 'web', power: 'off' }
  const db = { id: 'a-2', source_name: 'db', power: 'on' }

  it.each<[string, string | undefined, Vm[], unknown[]]>([
    ['keeps the tick and answers of an item of which something else changed, by its itemKey', 'id', [web, { ...db, power: 'off' }], [{ ...db, power: 'off', name: 'db-copy' }]],
    ['keeps them with the item where the list moved it', 'id', [db], [{ ...db, name: 'db-copy' }]],
    ['gives them to no other item, once the item left', 'id', [web, { ...web, id: 'a-3' }], []],
    ['keeps them without an itemKey while the item stays the same, another one changed', undefined, [{ ...web, power: 'on' }, db], [{ ...db, name: 'db-copy' }]],
    ['lets them go without an itemKey once the item changed', undefined, [web, { ...db, power: 'off' }], []],
  ])('%s', async (_, itemKey, after, imported) => {
    let list: Vm[] = [web, db]
    const sent: unknown[] = []
    const app = await mountApp('/import-vms', { pages: pages(itemKey) }, async (name: string, options?: InvokeOptions) => {
      if (name === 'import') sent.push((options?.body as { vms?: unknown }).vms ?? [])
      return { items: list }
    })
    await shown(() => button('Yes'))
    await tick(1)
    await type('Name', 'db-copy')
    expect(input('Name')?.value).toBe('db-copy')
    list = after
    await lookAgain()
    await press('Import')
    expect(sent).toEqual([imported])
    await app.unmount()
  })
})

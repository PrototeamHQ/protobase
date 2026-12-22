// @vitest-environment jsdom
import { act } from 'react'
import { focusManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeOptions } from '@protobase/client'
import { Form, FunctionData, Input, ItemsInput, page, Page, Segmented } from '@protobase/layout'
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

type Guest = { id: number; source_name: string; power?: string; nics?: Array<{ name: string }> }

// The VMs a read of the host chosen answers, which one slot holds
const hostPage = (own: Record<string, unknown>) => [
  page(
    'import-vms',
    Page({
      title: 'Import VMs',
      children: Form({
        submit: 'Import',
        call: 'import',
        children: [
          Segmented({ name: 'host', label: 'Host', choices: [{ id: 'h1', name: 'First host' }, { id: 'h2', name: 'Second host' }], defaultValue: 'h1' }),
          FunctionData({ name: 'read', function: 'host_vms', query: { host: '{{@form.host}}' }, children: '' }),
          ItemsInput({
            name: 'vms',
            label: 'VMs',
            items: '{{@data.read.items}}',
            heading: '{{source_name}}',
            tick: 'Import it',
            ...own,
            children: [
              Input({ name: 'name', label: 'Name' }),
              ItemsInput({ name: 'nics', label: 'NICs', items: '{{nics}}', itemKey: 'name', listKey: '{{id}}', heading: '{{name}}', tick: 'Join it', children: Input({ name: 'network', label: 'Network' }) }),
            ],
          }),
        ],
      }),
    }),
  ).toModel(),
]

const mountHosts = async (own: Record<string, unknown>, hosts: Record<string, Guest[] | Promise<Guest[]>>, more: Record<string, Guest[]> = {}) => {
  const sent: Array<{ vms?: Array<Record<string, unknown>> }> = []
  const app = await mountApp('/import-vms', { pages: hostPage(own) }, async (name: string, options?: InvokeOptions) => {
    if (name === 'import') sent.push(options?.body as (typeof sent)[number])
    const host = String(options?.query?.host)
    if (options?.query?.page_token) return { items: more[host] }
    return { items: (await hosts[host]) ?? [], ...(more[host] && { next_page_token: 'next' }) }
  })
  const imported = async () => {
    await press('Import')
    return sent.at(-1)?.vms ?? []
  }
  return { imported, unmount: app.unmount }
}

describe('an ItemsInput of a list one slot holds', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.useFakeTimers({ toFake: ['Date'] })
  })
  afterEach(() => {
    focusManager.setFocused(undefined)
    vi.useRealTimers()
  })
  const keyed = { itemKey: 'id', listKey: '{{@form.host}}' }

  it("starts another list afresh by its listKey, though its items' keys be the same", async () => {
    const page = await mountHosts(keyed, { h1: [{ id: 1, source_name: 'web' }, { id: 2, source_name: 'db' }], h2: [{ id: 1, source_name: 'mail' }, { id: 2, source_name: 'dns' }] })
    await shown(() => button('Yes'))
    await tick(0)
    await type('Name', 'web-copy')
    await press('Second host')
    await shown(() => (document.body.textContent?.includes('mail') ? true : undefined))
    await settle()
    expect(input('Name')).toBeUndefined()
    await tick(0)
    expect(input('Name')?.value).toBe('')
    expect(await page.imported()).toEqual([{ id: 1, source_name: 'mail' }])
    await page.unmount()
  })

  it('keeps the tick and answers of the same list read again, an item of it changed or moved', async () => {
    const hosts = { h1: [{ id: 1, source_name: 'web', power: 'on' }, { id: 2, source_name: 'db', power: 'on' }] }
    const page = await mountHosts(keyed, hosts)
    await shown(() => button('Yes'))
    await tick(1)
    await type('Name', 'db-copy')
    hosts.h1 = [{ id: 2, source_name: 'db', power: 'off' }, { id: 1, source_name: 'web', power: 'on' }]
    await lookAgain()
    expect(await page.imported()).toMatchObject([{ id: 2, power: 'off', name: 'db-copy' }])
    await page.unmount()
  })

  it('takes any list but the same one grown for another one without a listKey', async () => {
    const hosts = { h1: [{ id: 1, source_name: 'web', power: 'on' }] as Guest[] }
    const page = await mountHosts({}, hosts)
    await shown(() => button('Yes'))
    await tick(0)
    await type('Name', 'web-copy')
    hosts.h1 = [{ id: 1, source_name: 'web', power: 'on' }, { id: 2, source_name: 'db' }]
    await lookAgain()
    expect(input('Name')?.value).toBe('web-copy')
    hosts.h1 = [{ id: 2, source_name: 'db' }, { id: 1, source_name: 'web', power: 'on' }]
    await lookAgain()
    expect(await page.imported()).toEqual([])
    await page.unmount()
  })

  const web1 = { id: 1, source_name: 'web' }
  const mail1 = { id: 1, source_name: 'mail' }

  it.each<[string, Guest[]]>([
    ['grew', [mail1, { id: 2, source_name: 'dns' }]],
    ['moved', [{ id: 3, source_name: 'ntp' }, mail1]],
  ])('keeps a tick given after the switch to a list of the same keys, once that list %s', async (_, after) => {
    const hosts = { h1: [web1], h2: [mail1] }
    const page = await mountHosts(keyed, hosts)
    await shown(() => button('Yes'))
    await press('Second host')
    await shown(() => (document.body.textContent?.includes('mail') ? true : undefined))
    await settle()
    await tick(0)
    await type('Name', 'mail-copy')
    hosts.h2 = after
    await lookAgain()
    expect(await page.imported()).toEqual([{ ...mail1, name: 'mail-copy' }])
    await page.unmount()
  })

  it('keeps it once that list lost another item', async () => {
    const hosts = { h1: [web1, { id: 2, source_name: 'db' }], h2: [mail1, { id: 2, source_name: 'dns' }] }
    const page = await mountHosts(keyed, hosts)
    await shown(() => button('Yes'))
    await press('Second host')
    await shown(() => (document.body.textContent?.includes('mail') ? true : undefined))
    await settle()
    await tick(0)
    hosts.h2 = [mail1]
    await lookAgain()
    expect(await page.imported()).toEqual([mail1])
    await page.unmount()
  })

  it('takes a tick given while the next list is on its way for the old list', async () => {
    const hosts: Record<string, Guest[] | Promise<Guest[]>> = { h1: [web1] }
    let answer = (_: Guest[]) => {}
    hosts.h2 = new Promise((resolve) => (answer = resolve))
    const page = await mountHosts(keyed, hosts)
    await shown(() => button('Yes'))
    await press('Second host')
    await settle()
    await tick(0)
    await act(async () => answer([mail1]))
    await shown(() => (document.body.textContent?.includes('mail') ? true : undefined))
    await settle()
    expect(await page.imported()).toEqual([])
    await page.unmount()
  })

  it("keeps a tick on a function's list, read before under another query with the same keys, once More reads on", async () => {
    const items = { function: 'host_vms', query: { host: '{{@form.host}}' } }
    const page = await mountHosts({ items, itemKey: 'id' }, { h1: [web1], h2: [mail1] }, { h1: [{ id: 2, source_name: 'dns' }] })
    await shown(() => button('Yes'))
    await press('Second host')
    await shown(() => (document.body.textContent?.includes('mail') ? true : undefined))
    await press('First host')
    await shown(() => (document.body.textContent?.includes('web') ? true : undefined))
    await settle()
    await tick(0)
    await press('More')
    await shown(() => (document.body.textContent?.includes('dns') ? true : undefined))
    await settle()
    expect(await page.imported()).toEqual([web1])
    await page.unmount()
  })

  const nics = [{ name: 'net0' }]
  const web = { id: 1, source_name: 'web', nics }
  const db = { id: 2, source_name: 'db', nics }
  // web ticked with its one NIC, whose network is typed
  const joined = async (hosts: Record<string, Guest[]>) => {
    const page = await mountHosts(keyed, hosts)
    await shown(() => button('Yes'))
    await tick(0)
    await tick(1)
    await type('Network', 'lan')
    return page
  }

  it("moves the ticks and answers of an item's own list with the item", async () => {
    const hosts = { h1: [web, db] }
    const page = await joined(hosts)
    hosts.h1 = [db, web]
    await lookAgain()
    expect(await page.imported()).toEqual([{ ...web, nics: [{ name: 'net0', network: 'lan' }] }])
    await page.unmount()
  })

  it("drops the ticks and answers of an item's own list with the list the item was in", async () => {
    const page = await joined({ h1: [web, db], h2: [{ ...web, source_name: 'mail' }] })
    await press('Second host')
    await shown(() => (document.body.textContent?.includes('mail') ? true : undefined))
    await settle()
    await tick(0)
    expect(await page.imported()).toEqual([{ id: 1, source_name: 'mail' }])
    await page.unmount()
  })
})

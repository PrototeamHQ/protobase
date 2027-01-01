import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { Router, useRouter } from './router'

const meta = { title: 'Shell/Router back', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// The router the probe sees, read by the checks
let router: ReturnType<typeof useRouter> | undefined

const Probe = () => {
  router = useRouter()
  return <p>{router.path}</p>
}

const shown = (path: string) => waitFor(() => expect(router?.path).toBe(path))

// A step through the browser history, landed once the browser says so: the page may show the same path before and after
const traverse = (delta: number) =>
  new Promise<void>((resolve) => {
    window.addEventListener('popstate', () => resolve(), { once: true })
    window.history.go(delta)
  })

/**
 * On the real browser history: Back to a page is the browser's Back only where the entry behind is that page, which
 * each entry knows of itself; a page visited twice is never taken for the one behind after a jump of several steps, nor
 * an entry replaced since for the page it was.
 */
export const BackIsHistoryChecks: StoryObj = {
  name: 'Back is the browser Back only to the entry behind (checks)',
  tags: ['play', '!dev'],
  render: () => {
    window.history.replaceState(null, '', '/dashboard')
    return (
      <Router>
        <Probe />
      </Router>
    )
  },
  play: async () => {
    await shown('/dashboard')
    for (const path of ['/orders/1', '/orders', '/orders/1', '/orders']) {
      router!.navigate(path)
      await shown(path)
    }
    expect(router!.backIsHistory('/orders/1')).toBe(true)
    expect(router!.backIsHistory('/dashboard')).toBe(false)
    // Three steps back lands on the first /orders/1, whose entry behind is /dashboard, not /orders
    await traverse(-3)
    await shown('/orders/1')
    expect(router!.backIsHistory('/dashboard')).toBe(true)
    expect(router!.backIsHistory('/orders')).toBe(false)
    // One step back from the second /orders/1 is /orders
    await traverse(2)
    await shown('/orders/1')
    expect(router!.backIsHistory('/orders')).toBe(true)
    // The entry behind, replaced by another page since, leads back to that page
    await traverse(-1)
    router!.navigate('/customers', { replace: true })
    await shown('/customers')
    await traverse(1)
    await shown('/orders/1')
    expect(router!.backIsHistory('/orders')).toBe(false)
    expect(router!.backIsHistory('/customers')).toBe(true)
    // Only at the same address, filters included
    await traverse(-1)
    router!.navigate('/customers?filter=new', { replace: true })
    await waitFor(() => expect(router?.params.get('filter')).toBe('new'))
    await traverse(1)
    await shown('/orders/1')
    expect(router!.backIsHistory('/customers?filter=old')).toBe(false)
    expect(router!.backIsHistory('/customers?filter=new')).toBe(true)
    expect(router!.backIsHistory('/customers')).toBe(false)
  },
}

const Reloading = () => {
  const [loads, setLoads] = useState(0)
  return (
    <>
      <button type="button" onClick={() => setLoads(loads + 1)}>Reload</button>
      <Router key={loads}>
        <Probe />
      </Router>
    </>
  )
}

/** Going back to a list whose filters changed since, after a reload too, opens the filters asked for, not the changed ones. */
export const ChangedFiltersChecks: StoryObj = {
  name: 'Back to a list opens it with the filters asked for (checks)',
  tags: ['play', '!dev'],
  render: () => {
    window.history.replaceState(null, '', '/orders?filter=old')
    return <Reloading />
  },
  play: async ({ canvasElement }) => {
    const filter = () => router?.params.get('filter')
    await shown('/orders')
    router!.navigate('/orders/1')
    await shown('/orders/1')
    await traverse(-1)
    router!.navigate('/orders?filter=new', { replace: true })
    await waitFor(() => expect(filter()).toBe('new'))
    await traverse(1)
    await shown('/orders/1')
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Reload' }))
    await shown('/orders/1')
    router!.back('/orders?filter=old')
    await shown('/orders')
    expect(filter()).toBe('old')
  },
}

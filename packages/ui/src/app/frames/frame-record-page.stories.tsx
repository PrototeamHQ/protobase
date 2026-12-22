import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type Client } from '@protobase/client'
import { frame, Text } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Frame', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly(), name: f.text() })
  .primaryKey((r) => r.id)

// A remote screen of the machine: a page that says it is ready, then draws nothing of its own
const Screen = frame('Screen', { bundle: './screen/main.ts', needs: 'record', fullscreen: true, fallback: [Text({ children: 'The screen is not running' })] })
const screenPage = `<!doctype html><html><head><title>Screen</title></head><body><script>parent.postMessage({ protobase: 'frame', v: 1, kind: 'ready', wants: [] }, '*')</script></body></html>`

const machinesView = view<typeof machines>('machines').record({ frame: Screen({}) })

const Machines = () => {
  const [client] = useState(() => {
    const api = fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], rows: { machines: [{ id: 1, name: 'web-1' }] } })
    // The page as a build serves it, here without its hash
    const src = URL.createObjectURL(new Blob([screenPage], { type: 'text/html' }))
    const meta: Client['meta'] = async (...args) => {
      const served = await api.client.meta(...args)
      return served.status === 'modified' ? { ...served, meta: { ...served.meta, frames: { Screen: { src } } } } : served
    }
    return { ...api.client, meta }
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/machines/1" />
    </div>
  )
}

/** The record's frame fills the area beside the sidebar, as tall as it, and may show itself on the whole screen. */
export const FillsTheArea: StoryObj = {
  tags: ['play'],
  render: () => <Machines />,
  play: async ({ canvasElement }) => {
    const shown = await waitFor(() => {
      const found = canvasElement.querySelector<HTMLIFrameElement>('[data-frame="Screen"] iframe')
      if (!found) throw new Error('The frame is not drawn yet')
      return found
    })
    await expect(shown).toHaveAttribute('allow', 'fullscreen')
    await expect(shown).toHaveAttribute('sandbox', 'allow-scripts')
    const area = shown.closest('[data-frame="Screen"]')!.parentElement!.getBoundingClientRect()
    await waitFor(() => expect(Math.abs(shown.getBoundingClientRect().height - area.height)).toBeLessThan(2))
    await expect(area.height).toBeGreaterThan(400)
    // The page draws no heading of its own, so the breadcrumb names the record
    await expect(within(canvasElement).queryByRole('heading', { name: 'web-1' })).toBeNull()
  },
}

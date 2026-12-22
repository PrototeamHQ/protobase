import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession, type Client, type RecordCall } from '@protobase/client'
import { Call, compileReadPlan, Show, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Call', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'u-ann', email: 'ann@example.test', name: 'Ann Lee', role: 'admin' })

// A support line's phone calls: the record page holds the call while it goes on, which the line's function admits
// staff and the caller to, with no component of the app's own

const phoneCalls = resource('phone_calls')
  .table('phone_calls')
  .fields({ id: f.integer().readOnly().filterable().sortable(), caller_number: f.text(), status: f.text() })
  .primaryKey((r) => r.id)

const callTree = Show({ when: "status != 'ended'", children: Call({ function: 'phone-call', query: { phone_call: '{{id}}' }, names: { caller: 'Caller' }, others: 'Staff member' }) })

const models = { phone_calls: phoneCalls.toModel() }

// The server plans each block tree for its caller; the fake one serves the views as given, so the story plans them as the server would
const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'phone_calls' }).plan } : item)
const withPlans = (model: ViewModel): ViewModel => ({ ...model, layout: model.layout.map(planned) })

const callsView = view<typeof phoneCalls>('phone_calls')
  .names({ singular: 'Phone call', plural: 'Phone calls' })
  .title((r) => r.caller_number)
  .layout((r) => [l.blocks(callTree), l.section('Call', [r.caller_number, r.status])])

const ongoing: RecordCall = {
  id: 'call-1',
  started_by: 'caller',
  started_at: new Date().toISOString(),
  ended_at: null,
  members: ['caller', 'u-ann'].map((member) => ({ member, joined_at: new Date().toISOString() })),
  removed: [],
}

// A record channel that tells nothing: the calls the page reads first are all it gets
const quietChannel = (() => ({ on: () => () => undefined, onStatus: () => () => undefined, leave: () => undefined })) as unknown as Client['channel']

/** The sockets the page asked for, so a play can check the query the record filled. */
const sockets: string[] = []

const CallPage = ({ url, calls = [] }: { url: string; calls?: RecordCall[] }) => {
  const [client] = useState(() => {
    const { client: base } = fakeApi({
      resources: Object.values(models),
      views: [withPlans(callsView.toModel())],
      rows: { phone_calls: [{ id: 7, caller_number: '+31 20 123 4567', status: 'active' }, { id: 8, caller_number: '+31 20 765 4321', status: 'ended' }] },
    })
    return {
      ...base,
      channel: quietChannel,
      calls: async () => calls,
      functionSocketUrl: (name: string, query?: Record<string, string>) => {
        const socket = `ws://app.example/api/functions/${name}?${new URLSearchParams(query)}`
        sockets.push(socket)
        return socket
      },
    }
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl={url} />
    </div>
  )
}

const desktop = { name: 'Desktop 1280', styles: { width: '1280px', height: '800px' }, type: 'desktop' }
const phone = { name: 'Phone 390', styles: { width: '390px', height: '844px' }, type: 'mobile' }
const atDesktop = { parameters: { viewport: { options: { desktop } } }, globals: { viewport: { value: 'desktop' } } }
const atPhone = { parameters: { viewport: { options: { phone } } }, globals: { viewport: { value: 'phone' } } }

/** A call going on, with how many are in it and Join. */
export const InProgress: StoryObj = { name: 'A call in progress, with Join', render: () => <CallPage url="/phone_calls/7" calls={[ongoing]} /> }

/** The page joining the call, on a phone: the check of the microphone and camera above the call's fields. */
export const JoiningOnAPhone: StoryObj = { ...atPhone, name: 'Joining the call on a phone', tags: ['phone'], render: () => <CallPage url="/phone_calls/7?call=join" calls={[ongoing]} /> }

export const InProgressChecks: StoryObj = {
  ...InProgress,
  ...atDesktop,
  name: 'A call in progress links to the page that joins it (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const mark = within((await canvas.findByText('Call in progress')).closest<HTMLElement>('[role="status"]')!)
    expect(mark.getByLabelText('2 people')).toHaveTextContent('2')
    expect(mark.getByRole('link', { name: 'Join' })).toHaveAttribute('href', '/phone_calls/7?call=join')
    expect(await canvas.findByRole('heading', { name: '+31 20 123 4567' })).toBeVisible()
  },
}

export const JoiningChecks: StoryObj = {
  ...JoiningOnAPhone,
  name: 'Joining asks for the socket of the call the record names (checks)',
  tags: ['play', '!dev', 'phone'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('region', { name: 'Your camera before you join' })).toBeVisible()
    expect(sockets).toContain('ws://app.example/api/functions/phone-call?phone_call=7')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}

export const EndedChecks: StoryObj = {
  ...atDesktop,
  name: 'An ended call shows no call, by its Show (checks)',
  tags: ['play', '!dev'],
  render: () => <CallPage url="/phone_calls/8" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: '+31 20 765 4321' })).toBeVisible()
    expect(canvas.queryByRole('link', { name: 'Start call' })).toBeNull()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession, type OrganizationPerson } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { fakeRelay } from '../testing/fake-relay'

const meta = { title: 'Record page/Conversation page/Notifications', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// A team chat whose channels each reader sets their own notifications for, and whose messages mention groups

const channels = resource('channels')
  .table('channels')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().sortable() })
  .primaryKey((r) => r.id)

const messages = resource('messages')
  .table('messages')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    channel_id: f.relation('channels').filterable(),
    author_id: f.text().readOnly().filterable(),
    body: f.text(),
    mentions: f.json(),
    mentioned_groups: f.json(),
    sent_at: f.timestamp().readOnly().sortable(),
  })
  .primaryKey((r) => r.id)
  .author((r) => r.author_id)
  .live()

const readPositions = resource('read_positions')
  .table('read_positions')
  .fields({ id: f.integer().readOnly().filterable(), user_id: f.text().readOnly().filterable(), channel_id: f.relation('channels').filterable(), last_read_id: f.integer() })
  .primaryKey((r) => r.id)
  .author((r) => r.user_id)

const settings = resource('notification_settings')
  .table('notification_settings')
  .fields({
    id: f.integer().readOnly().filterable(),
    user_id: f.text().readOnly().filterable(),
    channel_id: f.relation('channels').filterable(),
    level: f.enum(['all', 'mentions', 'nothing']).default('all'),
    muted: f.boolean().default(false),
  })
  .primaryKey((r) => r.id)
  .author((r) => r.user_id)

const groups = [
  { key: 'channel', label: 'Notify everyone in the conversation' },
  { key: 'here', label: 'Notify everyone online' },
]

const channelsView = view<typeof channels>('channels')
  .names({ singular: 'Channel', plural: 'Channels' })
  .title((r) => r.name)
  .nav({ recent: { orderBy: 'name asc', unread: true } })
  .record({
    conversation: {
      resource: 'messages',
      field: 'channel_id',
      sender: 'author_id',
      time: 'sent_at',
      text: 'body',
      mentions: 'mentions',
      mentionGroups: { field: 'mentioned_groups', groups },
      readPosition: { resource: 'read_positions', field: 'channel_id', message: 'last_read_id' },
      notifications: { resource: 'notification_settings', field: 'channel_id', level: 'level', muted: 'muted' },
      placeholder: 'Message #{{name}}',
    },
  })

const settingsView = view<typeof settings>('notification_settings')
  .nav({ hidden: true })
  .fields((r) => ({ level: r.level.valueLabels({ all: 'All messages', mentions: 'Mentions only', nothing: 'Nothing' }) }))

const people: OrganizationPerson[] = [
  { id: 'u-maya', name: 'Maya Jansen' },
  { id: 'u-sam', name: 'Sam Okafor' },
]

const acme = { id: 'org-acme', name: 'Acme', slug: 'acme' }

// Maya, a member of Acme
const session = (): AuthSession => {
  const base = createStaticSession('story-token', { id: 'u-maya', email: 'maya@acme.example', name: 'Maya Jansen', role: 'user' })
  return {
    ...base,
    status: async () => ({ ...(await base.status()), organizations: { create: 'everyone', roles: [] } }),
    organizations: {
      ...base.organizations,
      current: async () => ({ organization: acme, role: 'member', appRoles: [], memberId: 'm-maya', globalRoles: [] }),
      list: async () => [acme],
      people: async () => people,
    },
  }
}

const today = (hours: number, minutes: number) => {
  const at = new Date()
  at.setHours(hours, minutes, 0, 0)
  return at.toISOString()
}

// Maya muted #random; Sam's settings are not hers to read
const rows = () => ({
  channels: [
    { id: 1, name: 'general' },
    { id: 2, name: 'random' },
  ],
  messages: [
    { id: 1, channel_id: 1, author_id: 'u-sam', body: '@channel the release is out', mentions: [], mentioned_groups: ['channel'], sent_at: today(9, 0) },
    { id: 2, channel_id: 2, author_id: 'u-sam', body: 'Lunch?', mentions: [], mentioned_groups: [], sent_at: today(9, 5) },
  ],
  read_positions: [
    { id: 1, user_id: 'u-maya', channel_id: 1, last_read_id: 1 },
    { id: 2, user_id: 'u-maya', channel_id: 2, last_read_id: 0 },
  ],
  notification_settings: [
    { id: 1, user_id: 'u-maya', channel_id: 2, level: 'all', muted: true },
    { id: 2, user_id: 'u-sam', channel_id: 1, level: 'nothing', muted: true },
  ],
})

let stored: Record<string, Array<Record<string, unknown>>> = {}

const Chat = ({ url }: { url: string }) => {
  const [client] = useState(() => {
    const created = fakeApi({
      resources: [channels.toModel(), messages.toModel(), readPositions.toModel(), settings.toModel()],
      views: [channelsView.toModel(channels.toModel()), view('messages').nav({ hidden: true }).toModel(), view('read_positions').nav({ hidden: true }).toModel(), settingsView.toModel(settings.toModel())],
      rows: rows(),
      relay: fakeRelay({ noticed: ['channels'] }),
      // Like the server, a create stamps its author and a message its time
      beforeWrite: (name, row) => {
        if (name === 'messages' && !row.sent_at) Object.assign(row, { author_id: 'u-maya', sent_at: new Date().toISOString() })
        if ((name === 'notification_settings' || name === 'read_positions') && !row.user_id) row.user_id = 'u-maya'
      },
    })
    stored = created.rows
    return created.client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session()} initialUrl={url} workspace="Acme" />
    </div>
  )
}

const mayaGeneral = () => stored.notification_settings!.filter((row) => row.user_id === 'u-maya' && row.channel_id === 1)

/** The header's bell opens the reader's own setting for the channel: its levels and Mute. */
export const NotificationSetting: StoryObj = {
  name: "A channel's bell sets the reader's own notifications",
  render: () => <Chat url="/channels/1" />,
}

export const NotificationSettingChecks: StoryObj = {
  ...NotificationSetting,
  name: "A channel's bell sets the reader's own notifications (checks)",
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const bell = await canvas.findByRole('button', { name: 'Notifications' })
    await waitFor(() => expect(bell).toBeEnabled())
    await userEvent.click(bell)
    const popover = within(await within(document.body).findByRole('dialog', { name: 'Notifications' }))
    // Before Maya chose, the level a create gives shows, and it takes the focus
    const chosen = popover.getByRole('menuitemradio', { name: 'All messages' })
    expect(chosen).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(chosen).toHaveFocus())
    await userEvent.click(popover.getByRole('menuitemradio', { name: 'Mentions only' }))
    await waitFor(() => expect(mayaGeneral()).toEqual([expect.objectContaining({ level: 'mentions' })]))
    // A pick closes the popover and gives the focus back to the bell
    expect(bell).toHaveFocus()
    await userEvent.click(bell)
    const reopened = within(await within(document.body).findByRole('dialog', { name: 'Notifications' }))
    await waitFor(() => expect(reopened.getByRole('menuitemradio', { name: 'Mentions only' })).toHaveAttribute('aria-checked', 'true'))
    await userEvent.click(reopened.getByRole('switch', { name: 'Mute' }))
    // The same record changes: one per reader and channel
    await waitFor(() => expect(mayaGeneral()).toEqual([expect.objectContaining({ level: 'mentions', muted: true })]))
    expect(await canvas.findByRole('button', { name: 'Notifications, muted' })).toBeVisible()
    // Sam's own setting is untouched
    expect(stored.notification_settings!.find((row) => row.id === 2)).toMatchObject({ level: 'nothing', muted: true })
  },
}

export const MutedInSidebarChecks: StoryObj = {
  ...NotificationSetting,
  name: 'The sidebar draws a muted channel dimmed (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const recent = await within(canvasElement).findByRole('list', { name: 'Recent channels' })
    const random = await within(recent).findByRole('link', { name: /^random, muted/ })
    expect(random).toHaveClass('opacity-60')
    expect(random).not.toHaveClass('font-bold')
  },
}

export const GroupMentionChecks: StoryObj = {
  ...NotificationSetting,
  name: '@ lists the groups above the members and the message keeps them (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const log = within(await canvas.findByRole('log'))
    // A group a message holds shows picked out
    expect(await log.findByText('@channel')).toHaveClass('text-primary')
    const box = await canvas.findByRole('combobox', { name: 'Message' })
    await userEvent.type(box, '@')
    const options = within(await canvas.findByRole('listbox', { name: 'People to mention' }))
    await waitFor(() => expect(options.getAllByRole('option').map((option) => option.textContent)).toEqual(['@channel Notify everyone in the conversation', '@here Notify everyone online', 'Sam Okafor']))
    await userEvent.type(box, 'he')
    await userEvent.click(options.getByRole('option', { name: '@here Notify everyone online' }))
    await userEvent.type(box, 'standup in 5{Enter}')
    await waitFor(() => expect(stored.messages!.at(-1)).toMatchObject({ channel_id: 1, body: '@here standup in 5', mentions: [], mentioned_groups: ['here'] }))
    expect(await log.findByText('@here')).toHaveClass('text-primary')
  },
}

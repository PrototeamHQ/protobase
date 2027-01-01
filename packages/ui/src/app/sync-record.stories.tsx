import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type Client, type RecordSync, type SyncItem } from '@protobase/client'
import { f, l, resource, syncSource, view } from '@protobase/schema'
import { App } from './app'
import { fakeApi } from './testing/fake-api'
import { fakeSync } from './testing/fake-sync'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Sync/Record', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const crm = syncSource({ name: 'crm', label: 'CRM', url: 'https://crm.example.com', every: '1 minute' })
const contacts = resource('contacts')
  .table('contacts')
  .fields({ id: f.integer().readOnly().sortable(), external_id: f.text().optional().readOnly(), name: f.text(), score: f.integer().optional(), phone: f.text().optional() })
  .primaryKey((r) => r.id)
  .sync(crm, {
    path: 'contacts', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}), map: { name: 'name', score: 'score', phone: 'phone' },
    push: { update: ({ key, body }) => ({ method: 'PATCH', path: `contacts/${key}`, body }) },
  })
const contactsView = view<typeof contacts>('contacts').title((r) => r.name).icon('users').names({ singular: 'Contact', plural: 'Contacts' }).list((r) => ({ columns: [r.name] }))
const plain = contactsView.layout((r) => [l.section('Contact', [r.name, r.score, r.phone])])
const grouped = contactsView.layout((r) => [l.section('Contact', [r.name]), l.group('More', [l.section('Rating', [r.score])], { collapsed: true }), l.group('Other', [l.section('Reach', [r.phone])], { collapsed: true })])
const readFirst = contactsView.recordMode('read').layout((r) => [l.section('Contact', [r.name, r.score, r.phone])])
const factsView = contactsView.recordMode('read').fields((r) => ({ score: r.score.icon('star') })).layout((r) => [l.section('Contact', [r.score, r.phone], { presentation: 'facts' })])

const change = (field: string, values: Partial<SyncItem>): SyncItem => ({
  field, state: 'conflict', refusal: null, reason: null, ignored: false, old_value: 47, new_value: 55, source_value: 71,
  changed_by: { id: 'ada', name: 'Ada' }, changed_at: '2026-12-31T10:00:00.000Z', source_by: 'Ben', source_at: '2026-12-31T10:05:00.000Z', ...values,
})
const conflict = change('score', {})
const phoneConflict = change('phone', { old_value: '1', new_value: '020 555 6666', source_value: '020 555 1111' })
const refused = change('score', { state: 'failed', refusal: 'invalid', reason: 'Score must be between 0 and 100', new_value: 500, source_value: 47, source_by: null, source_at: null })

type Props = { items: SyncItem[]; shownAs?: typeof plain; reader?: 'ada' | 'eve'; mayEdit?: boolean; more?: Partial<RecordSync>; choices?: (all: unknown[]) => void; connect?: (client: Client) => void }

const Contact = ({ items, shownAs = plain, reader = 'ada', mayEdit = true, more, choices, connect }: Props) => {
  const [client] = useState(() => {
    const values = Object.fromEntries(items.map((item) => [item.field, item.new_value]))
    const { client: api } = fakeApi({
      resources: [contacts.toModel()], views: [shownAs.toModel()], rows: { contacts: [{ id: 1, external_id: 'c1', name: 'Grace Hopper', score: 47, phone: '1', ...values }] },
      permissions: { contacts: { read: true, create: false, update: mayEdit, delete: false, conditional: [] } },
      // The app's own rule
      beforeWrite: (_resource, row) => {
        if (Number(row.score) > 1000) throw new ApiError({ type: 'urn:protobase:problem:invalid-record', title: 'Bad Request', status: 400, errors: [{ field: 'score', code: 'too_big', message: 'At most 1000' }] })
      },
    })
    const sync = fakeSync(api, { source: 'crm', held: false, in_source: true, items, ...more })
    choices?.(sync.choices)
    connect?.(sync.client)
    return sync.client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={createStaticSession('story-token', { id: reader, email: `${reader}@example.test`, name: reader, role: 'admin' })} initialUrl="/contacts/1" />
    </div>
  )
}

let made: unknown[] = []
let elsewhere: Client
const keep = (all: unknown[]) => { made = all }
const body = () => within(document.body)
const score = () => body().findByRole<HTMLInputElement>('textbox', { name: 'Score' })
const openMenu = async (sign: string) => {
  await userEvent.click(await body().findByRole('button', { name: sign }))
  return within(await body().findByRole('menu', { name: sign }))
}
const signs = (name: RegExp) => body().queryAllByRole('button', { name })
const anySign = /in CRM|not in CRM/

/** Both sides changed a field: its author reads what happened, sees either value in the field, and Save keeps the one shown. */
export const Conflict: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[conflict, phoneConflict]} choices={keep} />,
  play: async () => {
    expect(await body().findByText('2 fields you changed were also changed in CRM. The sign next to each says what happened and shows either value. Save keeps the ones in the form.')).toBeVisible()
    expect(await score()).toHaveValue('55')
    const menu = await openMenu('Score: also changed in CRM')
    expect(menu.getByText('Ben changed this in CRM after you saved yours.')).toBeVisible()
    expect(menu.getByRole('button', { name: 'Mine' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(menu.getByRole('button', { name: 'CRM' }))
    expect(await score()).toHaveValue('71')
    await userEvent.click(menu.getByRole('button', { name: 'Mine' }))
    expect(await score()).toHaveValue('55')
    await userEvent.click(menu.getByRole('button', { name: 'CRM' }))
    await userEvent.keyboard('{Escape}')
    await userEvent.click(body().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(made).toEqual([{ keep: { score: 'theirs', phone: 'ours' } }]))
    await waitFor(() => expect(signs(/also changed in CRM/)).toEqual([]))
    expect(await score()).toHaveValue('71')
  },
}

/** Typing chooses one's own side again, with what was typed. */
export const TypingChoosesMine: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[conflict]} choices={keep} />,
  play: async () => {
    let menu = await openMenu('Score: also changed in CRM')
    await userEvent.click(menu.getByRole('button', { name: 'CRM' }))
    await userEvent.keyboard('{Escape}')
    await userEvent.clear(await score())
    await userEvent.type(await score(), '43')
    menu = await openMenu('Score: also changed in CRM')
    expect(menu.getByRole('button', { name: 'Mine' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(body().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(made).toEqual([{ keep: { score: 'ours' } }]))
    expect(await score()).toHaveValue('43')
  },
}

/** A side shown goes back to one's own value once someone else settles the field, as there is no sign any more to change it with. */
export const SettledElsewhere: StoryObj = {
  tags: ['play'],
  // One is on its way, so the page looks again by itself.
  render: () => <Contact items={[conflict, { ...phoneConflict, state: 'waiting' }]} connect={(client) => { elsewhere = client }} />,
  play: async () => {
    const menu = await openMenu('Score: also changed in CRM')
    await userEvent.click(menu.getByRole('button', { name: 'CRM' }))
    await userEvent.keyboard('{Escape}')
    expect(await score()).toHaveValue('71')
    await elsewhere.settle('contacts', '1', { keep: { score: 'ours' } })
    await body().findByRole('button', { name: 'Score: not in CRM yet' }, { timeout: 8000 })
    expect(await score()).toHaveValue('55')
  },
}

/** Cancel drops the side that was chosen with the rest of the form, so it is not saved later. */
export const CancelDropsTheSide: StoryObj = {
  tags: ['play'],
  render: () => <Contact shownAs={readFirst} items={[conflict]} />,
  play: async () => {
    await userEvent.click(await body().findByRole('link', { name: 'Edit' }))
    const menu = await openMenu('Score: also changed in CRM')
    await userEvent.click(menu.getByRole('button', { name: 'CRM' }))
    await userEvent.keyboard('{Escape}')
    expect(await score()).toHaveValue('71')
    await userEvent.click(body().getByRole('link', { name: 'Cancel' }))
    await userEvent.click(await body().findByRole('link', { name: 'Edit' }))
    expect(await score()).toHaveValue('55')
  },
}

/** A save of a field nothing waited for shows at once that it is on its way. */
export const Saved: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[]} />,
  play: async () => {
    await userEvent.clear(await score())
    await userEvent.type(await score(), '48')
    await userEvent.click(body().getByRole('button', { name: 'Save' }))
    expect(await body().findByRole('button', { name: 'Score: not in CRM yet' })).toBeVisible()
  },
}

/** The app's own problem with a value goes with the value. */
export const RevertedAfterAnError: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[refused]} />,
  play: async () => {
    await body().findByRole('button', { name: 'Score: not saved in CRM' })
    await userEvent.clear(await score())
    await userEvent.type(await score(), '5000')
    await userEvent.click(body().getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect(await score()).toBeInvalid())
    const menu = await openMenu('Score: not saved in CRM')
    await userEvent.click(menu.getByRole('menuitem', { name: 'Revert value' }))
    await waitFor(async () => expect(await score()).toHaveValue('47'))
    expect(await score()).toBeValid()
  },
}

/** A refused value that is corrected is sent by the save alone. Where the other system changed the field too, it asks which value stays. */
export const Corrected: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[refused, change('phone', { state: 'failed', refusal: 'invalid', old_value: '1', new_value: 'none', source_value: '020 555 1111' })]} choices={keep} />,
  play: async () => {
    await body().findByRole('button', { name: 'Score: not saved in CRM' })
    await userEvent.clear(await score())
    await userEvent.type(await score(), '90')
    const phone = body().getByRole('textbox', { name: 'Phone' })
    await userEvent.clear(phone)
    await userEvent.type(phone, '020 555 6666')
    await userEvent.click(body().getByRole('button', { name: 'Save' }))
    expect(await body().findByRole('button', { name: 'Score: not in CRM yet' })).toBeVisible()
    expect(body().getByRole('button', { name: 'Phone: also changed in CRM' })).toBeVisible()
    expect(await score()).toHaveValue('90')
    expect(made).toEqual([])
  },
}

/** The other system did not take a value: why, and going back to the value it has. */
export const Refused: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[refused]} choices={keep} />,
  play: async () => {
    expect(await body().findByText('CRM did not accept a change you saved earlier. The sign next to the field says why. Save sends it again.')).toBeVisible()
    const menu = await openMenu('Score: not saved in CRM')
    expect(menu.getByText('CRM rejected the value saved earlier: Score must be between 0 and 100.')).toBeVisible()
    await userEvent.click(menu.getByRole('menuitem', { name: 'Revert value' }))
    await waitFor(async () => expect(await score()).toHaveValue('47'))
    await waitFor(() => expect(signs(anySign)).toEqual([]))
    expect(body().queryByRole('alert')).toBeNull()
    expect(body().getByRole('button', { name: 'Save' })).toBeDisabled()
  },
}

/** Ignored, the sign and the notice go; the value stays as unsaved, and Save sends it again. */
export const Ignored: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[refused]} choices={keep} />,
  play: async () => {
    const menu = await openMenu('Score: not saved in CRM')
    await userEvent.click(menu.getByRole('menuitem', { name: 'Ignore' }))
    await waitFor(() => expect(signs(anySign)).toEqual([]))
    expect(body().queryByRole('alert')).toBeNull()
    expect(await score()).toHaveValue('500')
    await userEvent.click(body().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(made).toEqual([{ ignore: ['score'] }, { keep: { score: 'ours' } }]))
    expect(await body().findByRole('button', { name: 'Score: not in CRM yet' })).toBeVisible()
  },
}

/** Someone else who may change the field chooses in a dialog, where neither side is chosen at first. */
export const SomeoneElseChooses: StoryObj = {
  tags: ['play'],
  render: () => <Contact reader="eve" items={[conflict]} choices={keep} />,
  play: async () => {
    await userEvent.click(await body().findByRole('button', { name: 'Score: also changed in CRM' }))
    const dialog = within(await body().findByRole('dialog', { name: 'Score: also changed in CRM' }))
    expect(dialog.getByText('Ben changed this in CRM after Ada saved it here.')).toBeVisible()
    const sides = dialog.getAllByRole('radio')
    expect(sides).toHaveLength(2)
    for (const side of sides) expect(side).not.toBeChecked()
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.click(dialog.getByRole('radio', { name: /^Ben changed it in CRM/ }))
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(made).toEqual([{ keep: { score: 'theirs' } }]))
    await waitFor(() => expect(body().queryByRole('dialog')).toBeNull())
    expect(await score()).toHaveValue('71')
  },
}

/** Whoever may not change the field reads what happened, and has nothing to choose. */
export const ReadOnly: StoryObj = {
  tags: ['play'],
  render: () => <Contact reader="eve" mayEdit={false} items={[conflict, { ...phoneConflict, source_at: null }]} />,
  play: async () => {
    await userEvent.click(await body().findByRole('button', { name: 'Score: also changed in CRM' }))
    const dialog = within(await body().findByRole('dialog', { name: 'Score: also changed in CRM' }))
    expect(dialog.getByText('You may not change this field, so someone else has to choose.')).toBeVisible()
    expect(dialog.queryByRole('radio')).toBeNull()
    expect(dialog.getAllByRole('listitem')).toHaveLength(2)
    await userEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0]!)
    await userEvent.click(body().getByRole('button', { name: 'Phone: also changed in CRM' }))
    const undated = within(await body().findByRole('dialog', { name: 'Phone: also changed in CRM' }))
    expect(undated.getAllByRole('listitem')).toHaveLength(2)
  },
}

/** A change that waits for the connection says so, and is no unsaved change. */
export const Held: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[{ ...conflict, state: 'waiting', source_value: 47, source_by: null, source_at: null }]} more={{ held: true }} />,
  play: async () => {
    await userEvent.click(await body().findByRole('button', { name: 'Score: not in CRM yet' }))
    const dialog = within(await body().findByRole('dialog', { name: 'Score: not in CRM yet' }))
    expect(dialog.getByText('Saved here. The connection with CRM is not working right now, so this is sent once it works again.')).toBeVisible()
    await userEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0]!)
    expect(body().getByRole('button', { name: 'Save' })).toBeDisabled()
  },
}

/** A record the other system refused to make has no value there to show or go back to. */
export const NotThereYet: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[refused]} more={{ in_source: false }} />,
  play: async () => {
    const menu = await openMenu('Score: not saved in CRM')
    expect(menu.queryByRole('group', { name: 'Value in the field' })).toBeNull()
    expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Ignore', 'What happened'])
  },
}

const gone = { ...refused, refusal: 'gone' as const, reason: null }

/** A record the other system no longer has gives no value to go back to either. */
export const Gone: StoryObj = {
  tags: ['play'],
  render: () => <Contact items={[gone]} />,
  play: async () => {
    const menu = await openMenu('Score: not saved in CRM')
    expect(menu.getByText('CRM no longer has this record, so the value saved earlier is not there.')).toBeVisible()
    expect(menu.queryByRole('group', { name: 'Value in the field' })).toBeNull()
    expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Ignore', 'What happened'])
  },
}

/** Nor does it for someone else, who reads what happened. */
export const GoneForSomeoneElse: StoryObj = {
  tags: ['play'],
  render: () => <Contact reader="eve" items={[gone]} />,
  play: async () => {
    await userEvent.click(await body().findByRole('button', { name: 'Score: not saved in CRM' }))
    const dialog = within(await body().findByRole('dialog', { name: 'Score: not saved in CRM' }))
    expect(dialog.queryByRole('button', { name: 'Revert value' })).toBeNull()
  },
}

/** A closed group opens for a field that waits for the reader, so the sign the notice names is in sight. */
export const InAClosedGroup: StoryObj = {
  tags: ['play'],
  render: () => <Contact shownAs={grouped} items={[conflict]} />,
  play: async () => {
    expect(await body().findByRole('button', { name: 'Score: also changed in CRM' })).toBeVisible()
    expect(body().queryByRole('textbox', { name: 'Phone' })).toBeNull()
  },
}

/** A key fact has the sign too, beside its icon or its label. */
export const KeyFacts: StoryObj = {
  tags: ['play'],
  render: () => <Contact shownAs={factsView} items={[conflict, phoneConflict]} />,
  play: async () => {
    expect(await body().findByRole('button', { name: 'Phone: also changed in CRM' })).toBeVisible()
    await userEvent.click(body().getByRole('button', { name: 'Score: also changed in CRM' }))
    expect(within(await body().findByRole('dialog', { name: 'Score: also changed in CRM' })).getByText('Ben changed this in CRM after you saved yours.')).toBeVisible()
  },
}

/** On a phone the choice rises from the bottom, as every menu there. */
export const OnAPhone: StoryObj = {
  tags: ['play', 'phone'],
  globals: { viewport: { value: 'mobile360' } },
  render: () => <Contact items={[conflict]} />,
  play: async () => {
    const menu = await openMenu('Score: also changed in CRM')
    expect(menu.getByText('Ben changed this in CRM after you saved yours.')).toBeVisible()
    expect(menu.getByRole('menuitem', { name: 'Revert value' })).toBeVisible()
  },
}

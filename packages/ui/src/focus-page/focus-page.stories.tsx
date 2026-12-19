import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { Field, FocusActions, FocusNotice, FocusPage, FocusPanel, FocusSlot, SearchPicker, Show, Text, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { f, resource, view, type ViewModel } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const meta = { title: 'Record page/Focus page', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// A trip's board on its focus page, with no component of the app's own: its notes are the surface, a field drawn by its
// field type; or a tree of blocks counts its pins, offers the places to pin in a panel and says when there are none.

const boards = resource('boards')
  .table('boards')
  .fields({
    id: f.integer().readOnly().dbDefault(),
    name: f.text().min(1),
    notes: f.text().optional(),
    pins: f.integer().default(0),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)

const places = resource('places')
  .table('places')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), country: f.text() })
  .primaryKey((r) => r.id)

const boardActions = view<typeof boards>('boards').actions((a) => [
  a.update('pin_all', { label: 'Pin all', set: { pins: 3 }, when: 'pins < 3' }),
  a.update('open_map', { label: 'Open the map', set: { pins: 3 }, when: 'pins > 5', otherwise: 'disable', reason: 'No map for this board yet' }),
  a.update('clear', { label: 'Clear the board', variant: 'danger', set: { pins: 0 }, when: 'pins > 0' }),
])

// The notes fill the page, as their field type draws them
const notesView = boardActions
  .names({ singular: 'Board', plural: 'Boards' })
  .title((r) => r.name)
  .fields((r) => ({ notes: r.notes.multiline() }))
  .record((r) => ({ surface: r.notes }))

const pinBoard = FocusPage({
  children: [
    FocusSlot({ zone: 'mode', children: Text({ children: '{{pins}} pins' }) }),
    FocusActions({ names: ['pin_all'] }),
    Show({ when: 'pins = 0', children: FocusNotice({ level: 'info', children: 'This board has no pins yet.' }) }),
    Field({ source: 'notes' }),
    FocusPanel({ name: 'add', title: 'Add a pin', opener: 'controls', children: SearchPicker({ resource: 'places', sort: ['id'], label: 'name', detail: 'country', search: 'Find a place' }) }),
  ],
})

const treeView = boardActions.names({ singular: 'Board', plural: 'Boards' }).title((r) => r.name).record({ focus: true, tree: pinBoard })

const placesView = view<typeof places>('places').names({ singular: 'Place', plural: 'Places' }).title((r) => r.name)

const models = { boards: boards.toModel(), places: places.toModel() }

// The server plans the focus tree for its caller; the fake one serves the views as given, so the story plans it as the server would
const withPlan = (model: ViewModel): ViewModel => {
  const page = model.record
  if (!page || !('tree' in page)) return model
  return { ...model, record: { ...page, reads: compileReadPlan(page.tree as LayoutNode, { models, root: 'boards' }).plan } }
}

const rows = () => ({
  boards: [{ id: 1, name: 'Spring trip', notes: 'Lisbon first.', pins: 1, updated_at: '2026-11-01T10:00:00.000Z' }],
  places: [
    { id: 1, name: 'Lisbon', country: 'Portugal' },
    { id: 2, name: 'Porto', country: 'Portugal' },
    { id: 3, name: 'Tallinn', country: 'Estonia' },
  ],
})

// The server refuses notes that name a place it does not serve, as a write hook would, under the notes field
const refuseMoscow = (resource: string, row: Record<string, unknown>) => {
  if (resource !== 'boards' || !String(row.notes ?? '').includes('Moscow')) return
  throw new ApiError({ type: 'urn:protobase:problem:invalid-input', title: 'Unprocessable Content', status: 422, detail: 'No trips go to Moscow', errors: [{ field: 'notes', message: 'No trips go to Moscow' }] })
}

let shown: ReturnType<typeof fakeApi> | undefined

const Board = ({ boardView }: { boardView: ViewModel }) => {
  const [api] = useState(() => {
    const made = fakeApi({ resources: Object.values(models), views: [withPlan(boardView), placesView.toModel()], rows: rows(), beforeWrite: refuseMoscow })
    shown = made
    return made
  })
  const [session] = useState(() => createStaticSession('story-token', { id: 'pip', email: 'pip@example.com', name: 'Pip', role: 'admin' }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/boards/1" workspace="Trips" />
    </div>
  )
}

/** One field as the surface, with nothing of its own: the framework gives it the bar, Save and the notices of a save. */
export const NotesPage: StoryObj = { name: 'A field as the surface', render: () => <Board boardView={notesView.toModel()} /> }

export const SurfaceChecks: StoryObj = {
  ...NotesPage,
  name: 'A field as the surface (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = await canvas.findByRole('region', { name: 'Spring trip' })
    const bar = within(canvas.getByRole('group', { name: 'Page tools' }))
    // The heading is hidden, the page does not scroll, and the surface takes what the bar leaves
    expect(canvas.getByRole('heading', { name: 'Spring trip', level: 1 })).toHaveClass('sr-only')
    expect(document.scrollingElement!.scrollHeight).toBe(window.innerHeight)
    expect(page.getBoundingClientRect().bottom).toBeCloseTo(window.innerHeight, 0)
    const notes = await within(page).findByRole('textbox')
    expect(notes).toHaveValue('Lisbon first.')
    // Save comes from the framework, and has nothing to do yet
    const save = bar.getByRole('button', { name: 'Save' })
    expect(save).toHaveAttribute('aria-disabled', 'true')

    // A change is a draft the framework saves; what the server refuses shows in a notice, and the draft stays
    await userEvent.type(notes, ' Then Moscow.')
    expect(save).toHaveAttribute('aria-disabled', 'false')
    expect(bar.getByRole('status')).toHaveTextContent(/^Unsaved/)
    await userEvent.click(save)
    expect(await canvas.findByText('Your changes were not saved.')).toBeVisible()
    expect(canvas.getByText(/No trips go to Moscow/)).toBeVisible()
    expect(notes).toHaveValue('Lisbon first. Then Moscow.')
    expect(shown!.rows.boards![0]!.notes).toBe('Lisbon first.')

    // Save works from the keyboard, as it stays focusable while there is nothing to save
    await userEvent.clear(notes)
    await userEvent.type(notes, 'Lisbon first, then Porto.')
    save.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(save).toHaveAttribute('aria-disabled', 'true'))
    expect(await bar.findByText('Saved')).toBeVisible()
    expect(save).toHaveFocus()
    expect(shown!.rows.boards![0]!.notes).toBe('Lisbon first, then Porto.')
    expect(canvas.queryByText('Your changes were not saved.')).toBeNull()

    // The view's actions are behind "...", with the form a link away
    await userEvent.click(bar.getByRole('button', { name: 'More' }))
    const menu = within(await within(document.body).findByRole('menu', { name: 'More' }))
    expect(menu.getByRole('menuitem', { name: 'Board details' })).toHaveAttribute('href', '/boards/1?standard=true')
    expect(menu.getByRole('menuitem', { name: 'Pin all' })).toBeVisible()
  },
}

/** A tree of blocks as the surface: the bar says how many pins, the places are a panel away, and a notice says when there are none. */
export const PinBoardPage: StoryObj = { name: 'A focus page of blocks', render: () => <Board boardView={treeView.toModel()} /> }

export const PinBoardChecks: StoryObj = {
  ...PinBoardPage,
  name: 'A focus page of blocks (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = await canvas.findByRole('region', { name: 'Spring trip' })
    const bar = within(canvas.getByRole('group', { name: 'Page tools' }))
    expect(await bar.findByText('1 pins')).toBeVisible()
    expect(await within(page).findByText('Lisbon first.')).toBeVisible()
    expect(bar.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')

    // The action the tree names sits in the bar by name, and the rest behind "...": one that does not apply yet is
    // disabled with its reason under it, and the danger one runs
    expect(bar.getByRole('button', { name: 'Pin all' })).toBeVisible()
    await userEvent.click(bar.getByRole('button', { name: 'More' }))
    const menu = within(await within(document.body).findByRole('menu', { name: 'More' }))
    expect(menu.getByRole('menuitem', { name: 'Board details' })).toHaveAttribute('href', '/boards/1?standard=true')
    const blocked = menu.getByRole('menuitem', { name: /^Open the map/ })
    expect(blocked).toBeDisabled()
    expect(blocked).not.toHaveAttribute('href')
    expect(within(blocked).getByText('No map for this board yet')).toBeVisible()
    await userEvent.click(menu.getByRole('menuitem', { name: 'Clear the board' }))
    expect(await bar.findByText('0 pins')).toBeVisible()
    // The tree's notice follows what the action changed
    expect(await canvas.findByText('This board has no pins yet.')).toBeVisible()
    await userEvent.click(bar.getByRole('button', { name: 'Pin all' }))
    expect(await bar.findByText('3 pins')).toBeVisible()
    await waitFor(() => expect(canvas.queryByText('This board has no pins yet.')).toBeNull())

    // A panel is a link away and takes the keyboard; the picker's arrow keys and Enter follow a place's link
    const left = within(page).getByText('Lisbon first.').getBoundingClientRect().left
    await userEvent.click(bar.getByRole('link', { name: 'Add a pin' }))
    const panel = within(await canvas.findByRole('complementary', { name: 'Add a pin' }))
    await waitFor(() => expect(canvasElement.ownerDocument.activeElement?.closest('aside, [role="complementary"]')).not.toBeNull())
    expect(within(page).getByText('Lisbon first.').getBoundingClientRect().left).toBe(left)
    await userEvent.type(await panel.findByRole('combobox', { name: 'Find a place' }), 'Portugal')
    await waitFor(() => expect(panel.getAllByRole('option')).toHaveLength(2))
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(await canvas.findByRole('heading', { name: 'Porto' })).toBeInTheDocument()
  },
}

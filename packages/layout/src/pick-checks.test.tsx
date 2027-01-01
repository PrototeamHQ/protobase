/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import type { FlowStep } from '@protobase/schema'
import { Page } from './blocks'
import { pageFindings } from './check-page'
import { Dialog } from './dialog'
import { FunctionCall, FunctionData, Input, RecordInput, Select } from './form-inputs'
import { ItemsInput } from './items-input'
import type { LayoutNode } from './node'
import { Form } from './page-form'
import { flowPickProblems } from './pick-checks'
import { field, model } from './testing/models'

const relation = (picks?: { can: string }) => field('room_id', 'relation', { relation: { resource: 'rooms', columns: ['room_id'], ...(picks && { picks }) } })
const models = {
  rooms: { ...model('rooms', [field('id', 'integer'), field('name', 'text')]), actionCapabilities: { book: 'Book' } },
  bookings: model('bookings', [field('id', 'integer'), relation({ can: 'book' })]),
  notes: model('notes', [field('id', 'integer'), relation()]),
}
const picksOf = (name: string) => ({ book: { room: { resource: 'rooms', can: 'book' } }, change: { room: { resource: 'rooms', can: 'update' } } })[name]
const input = { models, actions: () => new Set<string>(), functions: new Set(['book', 'change', 'open']), picks: picksOf }
const problems = (tree: LayoutNode) => pageFindings({ name: 'p', title: 'P', tree: <Page title="P">{tree}</Page> }, input).problems
const room = <RecordInput name="room" label="Room" resource="rooms" can="book" />

describe('a RecordInput with can', () => {
  it('goes to a function or relation that refuses the records it leaves out', () => {
    expect(problems(<Form submit="Book" call="book">{room}</Form>)).toEqual([])
    expect(problems(<Form submit="Book" call="book" body={{ room: '{{@form.room}}', day: 1 }}>{room}</Form>)).toEqual([])
    expect(problems(<Form submit="Book" create="bookings" body={{ room_id: '{{@form.room}}' }}>{room}</Form>)).toEqual([])
    const rooms = <RecordInput name="rooms" label="Rooms" resource="rooms" can="book" multiple />
    expect(problems(<Form submit="Book" create="bookings" each="rooms" body={{ room_id: '{{@form.rooms}}' }}>{rooms}</Form>)).toEqual([])
  })

  it('is refused where what it is sent to takes any record, or the records of another action', () => {
    for (const form of [<Form submit="Book" call="open">{room}</Form>, <Form submit="Book" create="notes" body={{ room_id: '{{@form.room}}' }}>{room}</Form>]) {
      expect(problems(form)).toEqual([expect.stringContaining("takes any record as \"room")])
    }
    expect(problems(<Form submit="Book" call="change">{room}</Form>)).toEqual([expect.stringContaining('the function "change" takes records of "rooms" by "update" as "room"')])
    expect(problems(<Form submit="Book" call="book" body={{ room: '{{@form.room}}', copy: 'of {{@form.room}}' }}>{room}</Form>)).toEqual([expect.stringContaining('takes any record as "copy"')])
  })

  it('goes from a block of the form only to a function that refuses them too, in its query or body', () => {
    const sent = { room: '{{@form.room}}' }
    const blocks = (name: string) => [
      <FunctionData name="seen" function={name} query={sent} />,
      <FunctionCall name="tried" function={name} label="Try" body={sent} />,
      <ItemsInput name="seats" label="Seats" items={{ function: name, query: sent }} />,
      <ItemsInput name="seats" label="Seats" items={{ function: name, body: sent }} />,
      <Select name="seat" label="Seat" choices={{ function: name, query: sent }} />,
    ]
    for (const block of blocks('book')) expect(problems(<Form submit="Book" call="book" body={sent}>{room}{block}</Form>), block.type).toEqual([])
    for (const block of blocks('open')) expect(problems(<Form submit="Book" call="book" body={sent}>{room}{block}</Form>), block.type).toEqual([expect.stringContaining('the function "open" takes any record as "room"')])
    const dialogs = [{ name: 'pick', tree: <Dialog title="Pick">{room}<FunctionData name="seen" function="open" query={sent} /></Dialog> }]
    expect(flowPickProblems([{ dialog: 'pick' }, { call: 'book', body: sent }], dialogs, picksOf)).toEqual([expect.stringContaining('the function "open" takes any record')])
  })

  it('is refused where nothing it is sent to says which field holds it', () => {
    expect(problems(<Form submit="Book" call="book" body={{ day: 1 }}>{room}</Form>)).toEqual([expect.stringContaining('is sent nowhere that refuses')])
    expect(problems(<Form submit="Book" call="book"><ItemsInput name="rooms" label="Rooms" items="{{rooms}}">{room}</ItemsInput></Form>)).toEqual([expect.stringContaining('is in an ItemsInput')])
  })

  it('names an action a role can be allowed on the resource', () => {
    expect(problems(<Form submit="Book" call="book"><RecordInput name="room" label="Room" resource="rooms" can="paint" /></Form>)).toContainEqual(expect.stringContaining('can: "paint" is nothing a role can be allowed on rooms: use one of update, delete, book'))
  })

  it("is checked in a flow's dialogs against the calls of its steps and buttons", () => {
    const dialogs = [{ name: 'pick', tree: <Dialog title="Pick">{room}<Input name="day" label="Day" /></Dialog> }]
    const flow = (call: string, button = call): FlowStep[] => [
      { dialog: 'pick', buttons: [{ label: 'Check', calls: [{ call: button, body: { room: '{{@form.room}}' } }] }] },
      { call, body: { room: '{{@form.room}}' } },
    ]
    expect(flowPickProblems(flow('book'), dialogs, picksOf)).toEqual([])
    expect(flowPickProblems(flow('book', 'open'), dialogs, picksOf)).toEqual([expect.stringContaining('the function "open" takes any record')])
    expect(flowPickProblems([{ dialog: 'pick' }], dialogs, picksOf)).toEqual([expect.stringContaining('is sent nowhere')])
  })
})

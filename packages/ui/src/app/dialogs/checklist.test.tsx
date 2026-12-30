// @vitest-environment jsdom
import { act } from 'react'
import { expect, it } from 'vitest'
import { Checklist, Dialog } from '@protobase/layout'
import { button, flow, mount, press, settle } from '../testing/flow-dialog-harness'

it('restores previous ticks by id and sends all ids in choice order, even with repeated labels', async () => {
  const choices = [{ id: 1, name: 'Notes' }, { id: 'all', name: 'All notebooks', coversAll: true }, { id: 2, name: 'Notes' }]
  const edit = Dialog({ title: 'Edit', submit: [{ text: 'Save' }], children: Checklist({ name: 'books', label: 'Notebooks', choices, defaultValue: [2] }) })
  const sent: unknown[] = []
  const { unmount } = await mount(flow([{ dialog: 'edit' }, { call: 'save' }]), { edit }, async (_, answers) => {
    sent.push(answers.form)
    return answers
  })
  const boxes = [...document.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')]
  const toggle = () => act(async () => boxes[0]!.click())
  await toggle()
  expect(boxes.map((box) => box.disabled)).toEqual([false, true, true])
  await toggle()
  expect(boxes.map((box) => box.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
  await toggle()
  await press('Save')
  expect(sent).toEqual([{ books: [1, 'all', 2] }])
  await unmount()
})

it('includes newly loaded boxes when the default covers all choices', async () => {
  const edit = Dialog({ title: 'Edit', submit: [{ text: 'Save' }], children: Checklist({ name: 'books', label: 'Notebooks', choices: { function: 'books' }, defaultValue: ['all'] }) })
  const pages = [{ choices: [{ id: 'all', name: 'All notebooks', coversAll: true }], next_page_token: 'more' }, [{ id: 2, name: 'Notes' }]]
  const sent: unknown[] = []
  const { unmount } = await mount(flow([{ dialog: 'edit' }, { call: 'save' }]), { edit }, async (_, answers) => {
    sent.push(answers.form)
    return answers
  }, async () => pages.shift())
  await settle()
  await press('More')
  expect(document.querySelector('[aria-label="Notes"]')?.getAttribute('aria-checked')).toBe('true')
  expect(button('Save')?.disabled).toBe(false)
  await press('Save')
  expect(sent).toEqual([{ books: ['all', 2] }])
  await unmount()
})

import { describe, expect, it } from 'vitest'
import { FieldInput, formPage, Section, Show } from '@protobase/layout'
import { shownAnswers } from './shown-answers'

describe('the answers of a form that show', () => {
  it('leaves out one whose question hangs on an answer that no longer shows, however far back', () => {
    const shown = shownAnswers(formPage([
      FieldInput({ source: 'a' }),
      Show({ when: '@form.a = true', children: FieldInput({ source: 'b' }) }),
      Show({ when: '@form.b = true', children: Section({ title: 'More', columns: 1, children: [FieldInput({ source: 'c' }), Show({ when: '@form.c = false', children: FieldInput({ source: 'd' }) })] }) }),
    ]))
    const all = { a: true, b: true, c: false, d: 'x' }
    expect(shown(all)).toEqual(all)
    expect(shown({ ...all, a: false })).toEqual({ a: false })
    expect(shown({ ...all, b: false })).toEqual({ a: true, b: false })
  })

  it('keeps one whose condition reads more than answers', () => {
    const shown = shownAnswers(formPage([FieldInput({ source: 'a' }), Show({ when: '@form.valid = true', children: FieldInput({ source: 'b' }) })]))
    expect(shown({ a: 1, b: 2 })).toEqual({ a: 1, b: 2 })
  })
})

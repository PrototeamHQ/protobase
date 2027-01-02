import { describe, expect, it } from 'vitest'
import { Show } from './blocks'
import { FieldInput } from './create-page'
import { createPageProblems } from './check-create-page'
import { formPage } from './form-page'
import { ImageOverlay, Pin, pinsOf } from './image-overlay'
import type { LayoutChildren, LayoutNode } from './node'
import { renderText } from './text/render-text'

const reading = Pin({ x: 0.5, y: 0.4, width: 0.5, label: 'Reading', children: FieldInput({ source: 'reading', label: 'Reading' }) })
const serial = Pin({ x: 0.5, y: 0.7, width: 0.5, label: 'Serial', children: FieldInput({ source: 'serial', label: 'Serial' }) })
const meter = (children: LayoutChildren, src = '/meter.svg') => ImageOverlay({ src, alt: 'A gas meter', children })
const problems = (children: LayoutChildren) => createPageProblems(formPage(children)).join('\n')

describe('fields on a picture', () => {
  it('have their pins in order, those a condition may hide too', () => {
    const shown = meter([reading, Show({ when: '@form.reading > 0', children: serial })])
    expect(pinsOf(shown).map(({ props }) => props.label)).toEqual(['Reading', 'Serial'])
    expect(problems(shown)).toBe('')
  })

  it('sit on a picture, at a place on it', () => {
    expect(problems(reading)).toContain('<Pin> is a spot on a picture; put it in an <ImageOverlay>')
    // The same pin on a picture does not place the one beside it
    const note = Pin({ x: 0.5, y: 0.5, width: 0.5, label: 'Note', children: 'Read it at eye level' })
    expect(problems([meter(note), note])).toMatch(/^[^\n]*<Pin> is a spot on a picture; put it in an <ImageOverlay>$/)
    expect(problems([meter(note), meter(note)])).toBe('')
    expect(problems(meter(Pin({ x: 0.5, y: 0.5, width: 0.5, label: 'Both', children: [serial] })))).toContain('<Pin> holds no <Pin>')
    expect(problems(meter(Pin({ x: 50, y: 0.5, width: 0.5, label: 'Far', children: 'Here' })))).toContain('a number from 0 to 1, a share of the picture')
    expect(problems(meter(Pin({ x: 0.5, y: 0.5, width: 0, label: 'Thin', children: 'Here' })))).toContain('a number above 0, up to 1')
    expect(problems(meter([reading, FieldInput({ source: 'serial' })]))).toContain('<ImageOverlay> holds <Pin>s; put <FieldInput> in one')
    expect(problems(meter(Show({ when: '@form.reading > 0', children: [serial, 'Here'] })))).toContain('<ImageOverlay> holds <Pin>s, not text; put it in one')
    const without = (fallback: string | LayoutNode) => problems(meter(Show({ when: '@form.reading > 0', fallback, children: serial })))
    expect(without(reading)).toBe('')
    expect(without(FieldInput({ source: 'reading' }))).toContain('<ImageOverlay> holds <Pin>s; put <FieldInput> in one')
    expect(without(Show({ when: '@form.serial = "x"', fallback: 'Here', children: reading }))).toContain('<ImageOverlay> holds <Pin>s, not text; put it in one')
    const again = (when: string) => Show({ when, children: Pin({ x: 0.5, y: 0.9, width: 0.5, label: 'Again', children: FieldInput({ source: 'reading' }) }) })
    expect(problems(meter([reading, again('@form.serial = "x"')]))).toContain('two <FieldInput>s ask for "reading" where both can show')
    expect(problems(meter(reading, 'meter.svg'))).toContain('"src" must be an https: URL or a path on the app\'s own origin')
  })

  it('read as the picture, then what it asks', () => {
    expect(renderText(meter([reading, serial]))).toBe('![A gas meter](/meter.svg)\n\n**Reading**\n\n**Serial**')
  })
})
